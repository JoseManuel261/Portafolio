import { NextRequest, NextResponse } from 'next/server'
import {
  fetchGitHubJson,
  getGitHubConnection,
  getGitHubUserAccessToken,
  getInstallationAccessToken,
  GitHubIntegrationError,
  requireAuthenticatedUser,
} from '@/lib/github-server'
import type { GitHubRepository } from '@/lib/github-types'

export const runtime = 'nodejs'

type InstallationRepositories = {
  total_count: number
  repositories: GitHubRepository[]
}

type UserInstallations = {
  total_count: number
  installations: {
    id: number
    account?: { login?: string } | null
    repository_selection: 'all' | 'selected'
  }[]
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request)
    const connection = await getGitHubConnection(user.id)
    if (!connection) {
      return NextResponse.json({
        authorized: false,
        connected: false,
        installations: [],
        repositories: [],
        hasMore: false,
      })
    }

    const requestedPage = Number(request.nextUrl.searchParams.get('page') ?? '1')
    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > 100) {
      throw new GitHubIntegrationError('El número de página no es válido.', 400)
    }

    const userToken = await getGitHubUserAccessToken(connection)
    const userInstallations = await fetchGitHubJson<UserInstallations>(
      '/user/installations?per_page=100&page=1',
      userToken,
    )
    const installations = userInstallations.installations.map(installation => ({
      id: installation.id,
      accountLogin: installation.account?.login ?? 'Cuenta GitHub',
      repositorySelection: installation.repository_selection,
    }))
    const installUrl = process.env.GITHUB_APP_SLUG
      ? `https://github.com/apps/${process.env.GITHUB_APP_SLUG}/installations/new`
      : null

    if (!connection.installation_id || !connection.account_login) {
      return NextResponse.json({
        authorized: true,
        connected: false,
        accountLogin: connection.github_login,
        installations,
        installUrl,
        repositories: [],
        hasMore: false,
      })
    }

    const selectedInstallation = userInstallations.installations.find(
      installation => installation.id === connection.installation_id,
    )
    if (!selectedInstallation) {
      return NextResponse.json({
        authorized: true,
        connected: false,
        accountLogin: connection.github_login,
        installations,
        installUrl,
        installationRevoked: true,
        repositories: [],
        hasMore: false,
      })
    }
    if (selectedInstallation.account?.login !== connection.account_login) {
      throw new GitHubIntegrationError('La cuenta de la instalación seleccionada cambió. Vuelve a seleccionarla.', 409)
    }

    const token = await getInstallationAccessToken(connection.installation_id)
    const data = await fetchGitHubJson<InstallationRepositories>(
      `/installation/repositories?per_page=100&page=${requestedPage}`,
      token,
    )

    return NextResponse.json({
      authorized: true,
      connected: true,
      accountLogin: connection.account_login,
      installations,
      installUrl,
      repositories: data.repositories,
      hasMore: data.total_count > requestedPage * 100,
      page: requestedPage,
    })
  } catch (error) {
    const status = error instanceof GitHubIntegrationError ? error.status : 500
    if (status === 500) console.error('GitHub repositories request failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudieron cargar los repositorios.' },
      { status },
    )
  }
}
