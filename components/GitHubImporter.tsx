'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Github, LoaderCircle, RefreshCw, Sparkles, Unlink } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { GitHubProjectDraft, GitHubRepository } from '@/lib/github-types'

type RepositoryResponse = {
  authorized: boolean
  connected: boolean
  accountLogin?: string
  installations: {
    id: number
    accountLogin: string
    repositorySelection: 'all' | 'selected'
  }[]
  installUrl?: string | null
  installationRevoked?: boolean
  repositories: GitHubRepository[]
  hasMore: boolean
  page?: number
}

async function githubRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.')

  const response = await fetch(path, {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${session.access_token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  const data = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'La solicitud a GitHub falló.')
  return data
}

export default function GitHubImporter() {
  const [authorized, setAuthorized] = useState(false)
  const [connected, setConnected] = useState(false)
  const [accountLogin, setAccountLogin] = useState('')
  const [installations, setInstallations] = useState<RepositoryResponse['installations']>([])
  const [installUrl, setInstallUrl] = useState('')
  const [repositories, setRepositories] = useState<GitHubRepository[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [drafts, setDrafts] = useState<GitHubProjectDraft[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const loadRepositories = useCallback(async (requestedPage = 1) => {
    setLoading(true)
    setError('')
    try {
      const data = await githubRequest<RepositoryResponse>(`/api/github/repos?page=${requestedPage}`)
      setAuthorized(data.authorized)
      setConnected(data.connected)
      setAccountLogin(data.accountLogin ?? '')
      setInstallations(data.installations)
      setInstallUrl(data.installUrl ?? '')
      setRepositories(data.repositories)
      setPage(requestedPage)
      setHasMore(data.hasMore)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudieron cargar los repositorios.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const currentUrl = new URL(window.location.href)
    const callbackResult = currentUrl.searchParams.get('github')
    if (callbackResult === 'authorized') setMessage('Cuenta GitHub autorizada. Selecciona una instalación para continuar.')
    if (callbackResult === 'error') setError('No se pudo completar la conexión con GitHub.')
    const installationId = Number(currentUrl.searchParams.get('installation_id'))
    if (callbackResult || currentUrl.searchParams.has('installation_id')) {
      window.history.replaceState({}, '', currentUrl.pathname)
    }
    void (async () => {
      let selectionError = ''
      if (Number.isSafeInteger(installationId) && installationId > 0) {
        try {
          await githubRequest('/api/github/installation', {
            method: 'POST',
            body: JSON.stringify({ installationId }),
          })
          setMessage('Instalación de GitHub conectada.')
        } catch (requestError) {
          selectionError = requestError instanceof Error
            ? requestError.message
            : 'No se pudo verificar la instalación.'
        }
      }
      await loadRepositories()
      if (selectionError) setError(selectionError)
    })()
  }, [loadRepositories])

  async function connectGitHub() {
    setLoading(true)
    setError('')
    try {
      const { url } = await githubRequest<{ url: string }>('/api/github/connect', { method: 'POST' })
      window.location.assign(url)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo conectar GitHub.')
      setLoading(false)
    }
  }

  async function disconnectGitHub() {
    setLoading(true)
    setError('')
    try {
      await githubRequest('/api/github/disconnect', { method: 'POST' })
      setAuthorized(false)
      setConnected(false)
      setAccountLogin('')
      setInstallations([])
      setInstallUrl('')
      setRepositories([])
      setSelectedIds([])
      setDrafts([])
      setMessage('GitHub se desconectó.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo desconectar GitHub.')
    } finally {
      setLoading(false)
    }
  }

  async function selectInstallation(installationId: number) {
    setLoading(true)
    setError('')
    try {
      await githubRequest('/api/github/installation', {
        method: 'POST',
        body: JSON.stringify({ installationId }),
      })
      setMessage('Instalación de GitHub conectada.')
      await loadRepositories()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo seleccionar la instalación.')
      setLoading(false)
    }
  }

  function toggleRepository(id: number) {
    setSelectedIds(current => current.includes(id)
      ? current.filter(selectedId => selectedId !== id)
      : current.length < 5 ? [...current, id] : current)
    setDrafts([])
  }

  async function generateDrafts() {
    setGenerating(true)
    setError('')
    setMessage('')
    try {
      const data = await githubRequest<{ drafts: GitHubProjectDraft[] }>('/api/github/generate', {
        method: 'POST',
        body: JSON.stringify({ repositoryIds: selectedIds }),
      })
      setDrafts(data.drafts)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudieron generar las propuestas.')
    } finally {
      setGenerating(false)
    }
  }

  function updateDraft(repositoryId: number, patch: Partial<GitHubProjectDraft>) {
    setDrafts(current => current.map(draft =>
      draft.repositoryId === repositoryId ? { ...draft, ...patch } : draft,
    ))
  }

  async function publishDrafts() {
    setPublishing(true)
    setError('')
    setMessage('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.')

      const payload = drafts.map(draft => ({
        user_id: session.user.id,
        github_repo_id: draft.repositoryId,
        title: draft.title,
        description: draft.description,
        long_description: draft.longDescription,
        category: draft.category,
        tags: draft.tags,
        image_url: draft.imageUrl,
        repo_url: draft.repoUrl,
        live_url: draft.liveUrl,
        status: draft.status,
        featured: draft.featured,
        sort_order: draft.sortOrder,
        updated_at: new Date().toISOString(),
      }))
      const { error: saveError } = await supabase
        .from('projects')
        .upsert(payload, { onConflict: 'github_repo_id' })

      if (saveError) throw new Error(saveError.message)
      setMessage(`${drafts.length} proyecto${drafts.length === 1 ? '' : 's'} publicado${drafts.length === 1 ? '' : 's'}.`)
      setDrafts([])
      setSelectedIds([])
      window.location.reload()
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'No se pudieron publicar los proyectos.')
    } finally {
      setPublishing(false)
    }
  }

  return (
    <section className="mb-8 border border-[var(--border)] bg-white p-5 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Github size={16} />
            <h2 className="font-display text-xl">Importar desde GitHub</h2>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Elige hasta 5 repositorios; revisa y edita el contenido generado antes de publicarlo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {authorized ? (
            connected ? (
            <>
              <button onClick={() => void loadRepositories(page)}
                disabled={loading}
                className="inline-flex items-center gap-2 border border-[var(--border)] px-3 py-2 text-xs hover:bg-[var(--surface)] disabled:opacity-50">
                <RefreshCw size={13} /> Actualizar
              </button>
              <button onClick={() => void disconnectGitHub()}
                disabled={loading}
                className="inline-flex items-center gap-2 border border-[var(--border)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-red-600 disabled:opacity-50">
                <Unlink size={13} /> Desconectar
              </button>
            </>
            ) : (
              <>
                <button onClick={() => void loadRepositories()}
                  disabled={loading}
                  className="inline-flex items-center gap-2 border border-[var(--border)] px-3 py-2 text-xs hover:bg-[var(--surface)] disabled:opacity-50">
                  <RefreshCw size={13} /> Buscar instalaciones
                </button>
                <button onClick={() => void disconnectGitHub()}
                  disabled={loading}
                  className="inline-flex items-center gap-2 border border-[var(--border)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-red-600 disabled:opacity-50">
                  <Unlink size={13} /> Desconectar
                </button>
                {installUrl && (
                  <a href={installUrl} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 bg-[var(--text)] px-3 py-2 text-xs text-[var(--bg)] hover:bg-[var(--accent-hover)]">
                    <Github size={13} /> Instalar app
                  </a>
                )}
              </>
            )
          ) : (
            <button onClick={() => void connectGitHub()}
              disabled={loading}
              className="inline-flex items-center gap-2 bg-[var(--text)] px-4 py-2 text-xs text-[var(--bg)] hover:bg-[var(--accent-hover)] disabled:opacity-50">
              {loading ? <LoaderCircle size={13} className="animate-spin" /> : <Github size={13} />}
              Conectar GitHub
            </button>
          )}
        </div>
      </div>

      {(message || error) && (
        <p role={error ? 'alert' : 'status'}
          className={`mt-4 text-xs ${error ? 'text-red-600' : 'text-emerald-700'}`}>
          {error || message}
        </p>
      )}

      {authorized && !connected && (
        <div className="mt-5">
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            Autorizado como <span className="font-medium text-[var(--text)]">{accountLogin}</span>.
            {' '}Selecciona una instalación para limitar el acceso a sus repositorios.
          </p>
          {installations.length > 0 ? (
            <div className="space-y-2">
              {installations.map(installation => (
                <div key={installation.id}
                  className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border)] p-3">
                  <div>
                    <p className="text-sm font-medium">{installation.accountLogin}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Repositorios {installation.repositorySelection === 'all' ? 'todos' : 'seleccionados'}
                    </p>
                  </div>
                  <button onClick={() => void selectInstallation(installation.id)}
                    disabled={loading}
                    className="border border-[var(--border)] px-3 py-2 text-xs hover:bg-[var(--surface)] disabled:opacity-50">
                    Usar instalación
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="border border-[var(--border)] p-3 text-xs text-[var(--text-muted)]">
              Aún no hay instalaciones autorizadas. Instala la GitHub App y vuelve a actualizar la lista.
            </p>
          )}
        </div>
      )}

      {connected && (
        <div className="mt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--text-muted)]">
              Conectado como <span className="font-medium text-[var(--text)]">{accountLogin}</span>
              {' · '}Seleccionados {selectedIds.length}/5
            </p>
            {selectedIds.length > 0 && (
              <button onClick={() => void generateDrafts()}
                disabled={generating}
                className="inline-flex items-center gap-2 bg-[var(--text)] px-3 py-2 text-xs text-[var(--bg)] hover:bg-[var(--accent-hover)] disabled:opacity-50">
                {generating
                  ? <LoaderCircle size={13} className="animate-spin" />
                  : <Sparkles size={13} />}
                Generar vista previa
              </button>
            )}
          </div>
          <p className="mb-3 text-[10px] text-[var(--text-muted)]">
            Para generar la propuesta se envían a Groq el nombre, descripción, temas y lenguajes de los repositorios seleccionados.
            No se envían el código fuente ni el contenido del README.
          </p>

          {loading ? (
            <p className="py-5 text-center text-xs text-[var(--text-muted)]">Cargando repositorios...</p>
          ) : repositories.length === 0 ? (
            <p className="py-5 text-center text-xs text-[var(--text-muted)]">
              Esta instalación no tiene repositorios disponibles.
            </p>
          ) : (
            <>
              <div className="max-h-72 divide-y divide-[var(--border)] overflow-y-auto border-y border-[var(--border)]">
                {repositories.map(repository => (
                  <label key={repository.id}
                    className="flex cursor-pointer items-start gap-3 py-3 hover:bg-[var(--surface)]">
                    <input type="checkbox"
                      checked={selectedIds.includes(repository.id)}
                      disabled={!selectedIds.includes(repository.id) && selectedIds.length >= 5}
                      onChange={() => toggleRepository(repository.id)}
                      className="mt-0.5 accent-[var(--text)]" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {repository.full_name}
                        {repository.private && (
                          <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">Privado</span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-[var(--text-muted)]">
                        {repository.description || 'Sin descripción en GitHub'}
                      </span>
                      <span className="mt-1 block text-[10px] text-[var(--text-muted)]">
                        {[repository.language, ...repository.topics].filter(Boolean).join(' · ') || 'Sin tecnologías detectadas'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <button onClick={() => void loadRepositories(page - 1)}
                  disabled={page <= 1 || loading}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40">
                  Anterior
                </button>
                <span className="text-[10px] text-[var(--text-muted)]">Página {page}</span>
                <button onClick={() => void loadRepositories(page + 1)}
                  disabled={!hasMore || loading}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40">
                  Siguiente
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {drafts.length > 0 && (
        <div className="mt-6 border-t border-[var(--border)] pt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg">Revisar propuesta de IA</h3>
              <p className="text-[10px] text-[var(--text-muted)]">Nada se publica hasta que confirmes.</p>
            </div>
            <button onClick={() => void publishDrafts()}
              disabled={publishing}
              className="inline-flex items-center gap-2 bg-[var(--text)] px-4 py-2 text-xs text-[var(--bg)] hover:bg-[var(--accent-hover)] disabled:opacity-50">
              {publishing
                ? <LoaderCircle size={13} className="animate-spin" />
                : <Check size={13} />}
              Publicar proyectos
            </button>
          </div>

          <div className="space-y-4">
            {drafts.map(draft => (
              <article key={draft.repositoryId} className="border border-[var(--border)] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-medium">{draft.fullName}</h4>
                    <p className="text-[10px] text-[var(--text-muted)]">Categoría sugerida: {draft.category}</p>
                  </div>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={draft.featured}
                      onChange={event => updateDraft(draft.repositoryId, { featured: event.target.checked })} />
                    Mostrar en inicio
                  </label>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Descripción corta
                    <textarea value={draft.description}
                      onChange={event => updateDraft(draft.repositoryId, { description: event.target.value })}
                      rows={3}
                      className="mt-1 block w-full resize-y border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Descripción detallada
                    <textarea value={draft.longDescription}
                      onChange={event => updateDraft(draft.repositoryId, { longDescription: event.target.value })}
                      rows={3}
                      className="mt-1 block w-full resize-y border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Categoría
                    <input value={draft.category}
                      onChange={event => updateDraft(draft.repositoryId, { category: event.target.value })}
                      className="mt-1 block w-full border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Tecnologías / tags (separados por comas)
                    <input value={draft.tags.join(', ')}
                      onChange={event => updateDraft(draft.repositoryId, {
                        tags: event.target.value.split(',').map(tag => tag.trim()).filter(Boolean),
                      })}
                      className="mt-1 block w-full border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Orden sugerido
                    <input type="number" min="1" value={draft.sortOrder}
                      onChange={event => updateDraft(draft.repositoryId, { sortOrder: Number(event.target.value) || 1 })}
                      className="mt-1 block w-full border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Imagen sugerida (URL)
                    <input value={draft.imageUrl ?? ''}
                      onChange={event => updateDraft(draft.repositoryId, { imageUrl: event.target.value || null })}
                      className="mt-1 block w-full border border-[var(--border)] p-2 text-xs normal-case tracking-normal text-[var(--text)] outline-none focus:border-[var(--text)]"
                      placeholder="Sin imagen" />
                  </label>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
