export type GitHubRepository = {
  id: number
  name: string
  full_name: string
  html_url: string
  private: boolean
  description: string | null
  language: string | null
  topics: string[]
  updated_at: string
  homepage: string | null
  archived: boolean
}

export type GitHubProjectDraft = {
  repositoryId: number
  fullName: string
  title: string
  description: string
  longDescription: string
  category: string
  tags: string[]
  featured: boolean
  sortOrder: number
  imageUrl: string | null
  repoUrl: string
  liveUrl: string | null
  status: 'completed' | 'in-progress' | 'archived'
}
