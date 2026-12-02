import { NextRequest, NextResponse } from 'next/server'
import {
  encryptGitHubToken,
  getServiceSupabaseClient,
  GitHubIntegrationError,
  verifySignedGitHubState,
} from '@/lib/github-server'

export const runtime = 'nodejs'

type GitHubUser = {
  id: number
  login: string
}

function dashboardRedirect(request: NextRequest, result: string) {
  const url = new URL('/admin/dashboard', request.url)
  url.searchParams.set('github', result)
  const response = NextResponse.redirect(url)
  response.cookies.set('github_install_state', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/github/callback',
    maxAge: 0,
  })
  return response
}

export async function GET(request: NextRequest) {
  try {
    const code = request.nextUrl.searchParams.get('code')
    const returnedState = request.nextUrl.searchParams.get('state')
    const cookieValue = request.cookies.get('github_install_state')?.value
    const state = cookieValue ? verifySignedGitHubState(cookieValue) : null

    if (!state || !code || !returnedState || state.nonce !== returnedState) {
      return dashboardRedirect(request, 'error')
    }

    const clientId = process.env.GITHUB_APP_CLIENT_ID
    const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      throw new GitHubIntegrationError('Falta configurar las credenciales OAuth de GitHub.', 503)
    }

    const callbackUrl = new URL('/api/github/callback', request.url).toString()
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        state: returnedState,
        redirect_uri: callbackUrl,
        code_verifier: state.codeVerifier,
      }),
      cache: 'no-store',
    })
    if (!tokenResponse.ok) throw new GitHubIntegrationError('GitHub rechazó la autorización.', 502)

    const tokenData = await tokenResponse.json() as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
      refresh_token_expires_in?: number
      error?: string
    }
    if (!tokenData.access_token) {
      throw new GitHubIntegrationError('GitHub no devolvió un token de acceso.', 502)
    }

    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${tokenData.access_token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      cache: 'no-store',
    })
    if (!userResponse.ok) throw new GitHubIntegrationError('No se pudo verificar la cuenta de GitHub.', 502)
    const githubUser = await userResponse.json() as GitHubUser
    const now = Date.now()

    const { error } = await getServiceSupabaseClient()
      .from('github_connections')
      .upsert(
        {
          user_id: state.userId,
          github_user_id: githubUser.id,
          github_login: githubUser.login,
          installation_id: null,
          account_login: null,
          access_token_encrypted: encryptGitHubToken(tokenData.access_token),
          refresh_token_encrypted: tokenData.refresh_token
            ? encryptGitHubToken(tokenData.refresh_token)
            : null,
          token_expires_at: tokenData.expires_in
            ? new Date(now + tokenData.expires_in * 1000).toISOString()
            : null,
          refresh_token_expires_at: tokenData.refresh_token_expires_in
            ? new Date(now + tokenData.refresh_token_expires_in * 1000).toISOString()
            : null,
          updated_at: new Date(now).toISOString(),
        },
        { onConflict: 'user_id' },
      )

    if (error) throw new GitHubIntegrationError('No se pudo guardar la autorización de GitHub.')
    return dashboardRedirect(request, 'authorized')
  } catch (error) {
    console.error('GitHub OAuth callback failed:', error)
    return dashboardRedirect(request, 'error')
  }
}
