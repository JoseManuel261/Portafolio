import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables')
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

// Types
export type Project = {
  id: string
  title: string
  description: string
  long_description?: string
  category?: string
  tags: string[]
  image_url?: string
  repo_url?: string
  live_url?: string
  github_repo_id?: number | null
  sort_order?: number
  status: 'completed' | 'in-progress' | 'archived'
  featured: boolean
  created_at: string
  updated_at: string
}

export type Profile = {
  id: string
  name: string
  title: string
  bio: string
  email: string
  github_url?: string
  linkedin_url?: string
  location: string
  skills: string[]
  updated_at: string
}
