import { NextRequest, NextResponse } from 'next/server'
import {
  getServiceSupabaseClient,
  GitHubIntegrationError,
  requireAuthenticatedUser,
} from '@/lib/github-server'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request)
    const { error } = await getServiceSupabaseClient()
      .from('github_connections')
      .delete()
      .eq('user_id', user.id)

    if (error) throw new GitHubIntegrationError('No se pudo desconectar GitHub.')
    return NextResponse.json({ connected: false })
  } catch (error) {
    const status = error instanceof GitHubIntegrationError ? error.status : 500
    if (status === 500) console.error('GitHub disconnect failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo desconectar GitHub.' },
      { status },
    )
  }
}
