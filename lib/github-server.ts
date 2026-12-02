import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createSign,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'

export class GitHubIntegrationError extends Error {
  constructor(message: string, public readonly status = 500) {
    super(message)
    this.name = 'GitHubIntegrationError'
  }
}

export type GitHubConnection = {
  user_id: string
  github_user_id: number
  github_login: string
  installation_id: number | null
  account_login: string | null
  access_token_encrypted: string
  refresh_token_encrypted: string | null
  token_expires_at: string | null
  refresh_token_expires_at: string | null
}

function requiredEnv(name: string) {
  const value = process.env[name]
  if (!value) throw new GitHubIntegrationError(`Falta configurar ${name}.`, 503)
  return value
}

function getPublicSupabaseClient() {
  return createClient(
    requiredEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requiredEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
}

export function getServiceSupabaseClient(): SupabaseClient {
  return createClient(
    requiredEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
}

export async function requireAuthenticatedUser(request: Request) {
  const authorization = request.headers.get('authorization')
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) throw new GitHubIntegrationError('Inicia sesión para continuar.', 401)

  const { data, error } = await getPublicSupabaseClient().auth.getUser(accessToken)
  if (error || !data.user) throw new GitHubIntegrationError('La sesión no es válida.', 401)
  return data.user
}

export async function getGitHubConnection(userId: string): Promise<GitHubConnection | null> {
  const { data, error } = await getServiceSupabaseClient()
    .from('github_connections')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw new GitHubIntegrationError('No se pudo consultar la conexión de GitHub.')
  return data
}

export function getGitHubAppJwt() {
  const appId = requiredEnv('GITHUB_APP_ID')
  const privateKey = requiredEnv('GITHUB_APP_PRIVATE_KEY').replace(/\\n/g, '\n')
  const now = Math.floor(Date.now() / 1000)
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsignedToken = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iat: now - 60,
    exp: now + 540,
    iss: appId,
  })}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsignedToken)
  return `${unsignedToken}.${signer.sign(privateKey, 'base64url')}`
}

function getTokenEncryptionKey() {
  const key = Buffer.from(requiredEnv('GITHUB_TOKEN_ENCRYPTION_KEY'), 'base64')
  if (key.length !== 32) {
    throw new GitHubIntegrationError('GITHUB_TOKEN_ENCRYPTION_KEY debe ser una clave base64 de 32 bytes.', 503)
  }
  return key
}

export function encryptGitHubToken(token: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getTokenEncryptionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.')
}

export function decryptGitHubToken(value: string) {
  const [encodedIv, encodedTag, encodedCiphertext] = value.split('.')
  if (!encodedIv || !encodedTag || !encodedCiphertext) {
    throw new GitHubIntegrationError('No se pudo descifrar el token de GitHub.', 500)
  }

  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      getTokenEncryptionKey(),
      Buffer.from(encodedIv, 'base64url'),
    )
    decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    throw new GitHubIntegrationError('El token guardado de GitHub no se pudo descifrar.', 500)
  }
}

export async function getGitHubUserAccessToken(connection: GitHubConnection) {
  const expiry = connection.token_expires_at ? Date.parse(connection.token_expires_at) : null
  if (!expiry || expiry > Date.now() + 2 * 60 * 1000) {
    return decryptGitHubToken(connection.access_token_encrypted)
  }

  if (
    !connection.refresh_token_encrypted ||
    (connection.refresh_token_expires_at && Date.parse(connection.refresh_token_expires_at) <= Date.now())
  ) {
    throw new GitHubIntegrationError('La autorización de GitHub expiró. Vuelve a conectar tu cuenta.', 401)
  }

  const form = new URLSearchParams({
    client_id: requiredEnv('GITHUB_APP_CLIENT_ID'),
    client_secret: requiredEnv('GITHUB_APP_CLIENT_SECRET'),
    grant_type: 'refresh_token',
    refresh_token: decryptGitHubToken(connection.refresh_token_encrypted),
  })
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    cache: 'no-store',
  })
  if (!response.ok) throw new GitHubIntegrationError('No se pudo renovar la autorización de GitHub.', 502)

  const refreshed = await response.json() as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    refresh_token_expires_in?: number
    error?: string
  }
  if (!refreshed.access_token) {
    throw new GitHubIntegrationError('La autorización de GitHub expiró. Vuelve a conectar tu cuenta.', 401)
  }

  const now = Date.now()
  const accessTokenEncrypted = encryptGitHubToken(refreshed.access_token)
  const { error } = await getServiceSupabaseClient()
    .from('github_connections')
    .update({
      access_token_encrypted: accessTokenEncrypted,
      refresh_token_encrypted: refreshed.refresh_token
        ? encryptGitHubToken(refreshed.refresh_token)
        : connection.refresh_token_encrypted,
      token_expires_at: refreshed.expires_in
        ? new Date(now + refreshed.expires_in * 1000).toISOString()
        : null,
      refresh_token_expires_at: refreshed.refresh_token_expires_in
        ? new Date(now + refreshed.refresh_token_expires_in * 1000).toISOString()
        : connection.refresh_token_expires_at,
      updated_at: new Date(now).toISOString(),
    })
    .eq('user_id', connection.user_id)

  if (error) throw new GitHubIntegrationError('No se pudo guardar la renovación del token de GitHub.')
  return refreshed.access_token
}

export async function getInstallationAccessToken(installationId: number) {
  const response = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${getGitHubAppJwt()}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      cache: 'no-store',
    },
  )

  if (!response.ok) {
    throw new GitHubIntegrationError('GitHub no pudo autorizar la instalación.', 502)
  }

  const data = await response.json() as { token?: string }
  if (!data.token) throw new GitHubIntegrationError('GitHub no devolvió un token de instalación.', 502)
  return data.token
}

export async function fetchGitHubJson<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: 'no-store',
  })

  if (!response.ok) {
    throw new GitHubIntegrationError('No se pudieron consultar los repositorios en GitHub.', 502)
  }
  return response.json() as Promise<T>
}

export type SignedGitHubState = {
  userId: string
  nonce: string
  codeVerifier: string
  expiresAt: number
}

export function createSignedGitHubState(userId: string) {
  const codeVerifier = randomBytes(32).toString('base64url')
  const state: SignedGitHubState = {
    userId,
    nonce: randomBytes(32).toString('base64url'),
    codeVerifier,
    expiresAt: Date.now() + 10 * 60 * 1000,
  }
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
  const payload = Buffer.from(JSON.stringify(state)).toString('base64url')
  const signature = createHmac('sha256', requiredEnv('GITHUB_APP_CLIENT_SECRET'))
    .update(payload)
    .digest('base64url')
  return { cookieValue: `${payload}.${signature}`, state, codeChallenge }
}

export function verifySignedGitHubState(cookieValue: string): SignedGitHubState | null {
  const [payload, signature] = cookieValue.split('.')
  if (!payload || !signature) return null

  const expected = createHmac('sha256', requiredEnv('GITHUB_APP_CLIENT_SECRET'))
    .update(payload)
    .digest('base64url')
  const actualBytes = Buffer.from(signature)
  const expectedBytes = Buffer.from(expected)
  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) {
    return null
  }

  try {
    const state = JSON.parse(Buffer.from(payload, 'base64url').toString()) as SignedGitHubState
    if (
      typeof state.userId !== 'string' ||
      typeof state.nonce !== 'string' ||
      typeof state.codeVerifier !== 'string' ||
      typeof state.expiresAt !== 'number' ||
      state.expiresAt < Date.now()
    ) return null
    return state
  } catch {
    return null
  }
}
