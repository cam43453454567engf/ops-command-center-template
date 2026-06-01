// Shared types for the SOP Library section.

export type Department = 'ceo' | 'ops' | 'sales' | 'creative' | 'client' | 'marketing';
export type Offer = 'ai_installation' | 'coaching' | 'all';
export type LinkType = 'google_doc' | 'loom' | 'notion' | 'other';
export type UserType = 'ceo' | 'team_member';

export interface SopRole {
  id: string;
  name: string;
  department: Department;
  bootcamp_name: string | null;
  visible_departments: Department[];
  offers: Offer[];
  color: string;
  icon: string;
  invite_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface SopTeamMember {
  id: string;
  name: string;
  email: string;
  role_id: string | null;
  user_type: UserType;
  status: 'active' | 'pending' | 'completed';
  start_date: string | null;
  avatar: string | null;
  created_at: string;
}

export interface SopBootcamp {
  id: string;
  name: string;
  slug: string;
  offer: Offer;
  role: string | null;
  department: Department;
  description: string | null;
  ramp_up_days: number | null;
  icon: string;
  color: string;
  sort_order: number;
  created_at: string;
}

export interface SopBootcampFolder {
  id: string;
  bootcamp_id: string;
  name: string;
  sort_order: number;
}

export interface SopBootcampModule {
  id: string;
  folder_id: string;
  name: string;
  sort_order: number;
  video_url: string | null;
  video_duration: string | null;
  sop_link: string | null;
  is_static: boolean;
  description: string | null;
}

export interface SopOngoing {
  id: string;
  name: string;
  position: string | null;
  department: Department;
  offer: Offer;
  link: string | null;
  link_type: LinkType | null;
  software: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface SopCeoVault {
  id: string;
  name: string;
  category: 'Strategy' | 'Finance' | 'HR' | 'Events' | 'Product' | string;
  link: string | null;
  link_type: LinkType | null;
  description: string | null;
  sort_order: number;
}
