import { NextRequest, NextResponse } from 'next/server'
import {
  createSignedGitHubState,
  GitHubIntegrationError,
  requireAuthenticatedUser,
} from '@/lib/github-server'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request)
    const clientId = process.env.GITHUB_APP_CLIENT_ID
    if (!clientId) throw new GitHubIntegrationError('Falta configurar GITHUB_APP_CLIENT_ID.', 503)
    const { cookieValue, state, codeChallenge } = createSignedGitHubState(user.id)
    const callbackUrl = new URL('/api/github/callback', request.url).toString()
    const authorizationUrl = new URL('https://github.com/login/oauth/authorize')
    authorizationUrl.searchParams.set('client_id', clientId)
    authorizationUrl.searchParams.set('redirect_uri', callbackUrl)
    authorizationUrl.searchParams.set('state', state.nonce)
    authorizationUrl.searchParams.set('scope', 'offline_access')
    authorizationUrl.searchParams.set('allow_signup', 'false')
    authorizationUrl.searchParams.set('code_challenge', codeChallenge)
    authorizationUrl.searchParams.set('code_challenge_method', 'S256')

    const response = NextResponse.json({ url: authorizationUrl.toString() })
    response.cookies.set('github_install_state', cookieValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/github/callback',
      maxAge: 10 * 60,
    })
    return response
  } catch (error) {
    const status = error instanceof GitHubIntegrationError ? error.status : 500
    if (status === 500) console.error('GitHub connection setup failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo iniciar la conexión.' },
      { status },
    )
  }
}
