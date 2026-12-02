import { NextRequest, NextResponse } from 'next/server'
import {
  fetchGitHubJson,
  getGitHubConnection,
  getGitHubUserAccessToken,
  getServiceSupabaseClient,
  GitHubIntegrationError,
  requireAuthenticatedUser,
} from '@/lib/github-server'

export const runtime = 'nodejs'

type UserInstallations = {
  installations: {
    id: number
    account?: { login?: string } | null
  }[]
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request)
    const body = await request.json() as { installationId?: unknown }
    if (
      typeof body.installationId !== 'number' ||
      !Number.isSafeInteger(body.installationId) ||
      body.installationId <= 0
    ) {
      throw new GitHubIntegrationError('Selecciona una instalación de GitHub válida.', 400)
    }

    const connection = await getGitHubConnection(user.id)
    if (!connection) throw new GitHubIntegrationError('Autoriza tu cuenta de GitHub primero.', 409)

    const githubUserToken = await getGitHubUserAccessToken(connection)
    const userInstallations = await fetchGitHubJson<UserInstallations>(
      '/user/installations?per_page=100&page=1',
      githubUserToken,
    )
    const installation = userInstallations.installations.find(
      item => item.id === body.installationId,
    )
    if (!installation) {
      throw new GitHubIntegrationError('La instalación no pertenece a la cuenta autorizada.', 403)
    }

    const accountLogin = installation.account?.login
    if (!accountLogin) {
      throw new GitHubIntegrationError('La instalación no pertenece a la cuenta autorizada.', 403)
    }

    const { error } = await getServiceSupabaseClient()
      .from('github_connections')
      .update({
        installation_id: installation.id,
        account_login: accountLogin,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id)

    if (error) throw new GitHubIntegrationError('No se pudo guardar la instalación seleccionada.')
    return NextResponse.json({ connected: true, accountLogin })
  } catch (error) {
    const status = error instanceof GitHubIntegrationError ? error.status : 500
    if (status === 500) console.error('GitHub installation selection failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo seleccionar la instalación.' },
      { status },
    )
  }
}
