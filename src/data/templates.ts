type HeaderStyle = 'left' | 'center' | 'right';

interface Template {
  id: string;
  name: string;
  headerStyle: HeaderStyle;
  category?: string;
  description?: string;
}

const _templates: Template[] = [
  { id: 'modern', name: 'Modern', headerStyle: 'left', category: 'professional' },
  { id: 'classic', name: 'Classic', headerStyle: 'center', category: 'professional' },
  { id: 'professional', name: 'Professional', headerStyle: 'left', category: 'professional' },
  { id: 'minimal', name: 'Minimal', headerStyle: 'left', category: 'minimal' },
  { id: 'creative', name: 'Creative', headerStyle: 'left', category: 'creative' },
  { id: 'executive', name: 'Executive', headerStyle: 'center', category: 'professional' },
  { id: 'ats', name: 'ATS Friendly', headerStyle: 'left', category: 'ats' },
  { id: 'corporate', name: 'Corporate', headerStyle: 'left', category: 'professional' },
  { id: 'simple', name: 'Simple', headerStyle: 'left', category: 'minimal' },
  { id: 'default', name: 'Default', headerStyle: 'left', category: 'professional' },
  { id: 'modern-professional', name: 'Modern Pro', headerStyle: 'left', category: 'professional' },
  { id: 'elegant', name: 'Elegant', headerStyle: 'center', category: 'professional' },
];

const fallback = _templates[0];

// ithu than magic - etha template thedinalum kedaikalana fallback tharum, crash aagathu
export const templates: any = Object.assign([..._templates], {
  find: (predicate: any) => {
    const result = _templates.find(predicate);
    return result || fallback;
  },
  findIndex: _templates.findIndex.bind(_templates),
  filter: _templates.filter.bind(_templates),
  map: _templates.map.bind(_templates),
});

export default templates;
import type { ResumeDesign } from '../types';

export type TemplateCategory =
  | 'Modern'
  | 'Professional'
  | 'Creative'
  | 'Minimal'
  | 'ATS Friendly';

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Modern',
  'Professional',
  'Creative',
  'Minimal',
  'ATS Friendly',
];

export const RESUME_TEMPLATES = [
  { id: 'tpl-modern-1', name: 'Modern', category: 'Modern', layout: 'single-column', atsFriendly: true, tier: 'free' },
  { id: 'tpl-classic-1', name: 'Classic', category: 'Professional', layout: 'single-column', atsFriendly: true, tier: 'free' },
  { id: 'tpl-professional-1', name: 'Professional', category: 'Professional', layout: 'two-column', atsFriendly: true, tier: 'free' },
  { id: 'tpl-minimal-1', name: 'Minimal', category: 'Minimal', layout: 'single-column', atsFriendly: true, tier: 'free' },
  { id: 'tpl-creative-1', name: 'Creative', category: 'Creative', layout: 'two-column', atsFriendly: false, tier: 'pro' },
  { id: 'tpl-executive-1', name: 'Executive', category: 'Professional', layout: 'single-column', atsFriendly: true, tier: 'pro' },
  { id: 'tpl-ats-1', name: 'ATS Friendly', category: 'ATS Friendly', layout: 'single-column', atsFriendly: true, tier: 'free' },
  { id: 'tpl-corporate-1', name: 'Corporate', category: 'Professional', layout: 'single-column', atsFriendly: true, tier: 'pro' },
  { id: 'tpl-simple-1', name: 'Simple', category: 'Minimal', layout: 'single-column', atsFriendly: true, tier: 'free' },
];

export const createDefaultDesign = (templateId: string): ResumeDesign => ({
  fontFamily: 'Arial',
  headingSize: 16,
  bodySize: 10,
  fontWeight: '600',
  lineSpacing: 1.4,
  sectionSpacing: 12,
  margins: 40,
  layout: templateId.includes('creative') || templateId.includes('professional-1')
    ? 'two-column'
    : 'single-column',
  headingColor: '#1e293b',
  accentColor: '#2563eb',
  backgroundColor: '#ffffff',
  sectionStyle: 'underline',
  dividerStyle: 'solid',
  showIcons: false,
});
export const COLOR_COMBINATIONS = [
  { name: 'Classic Blue', primary: '#2563eb', secondary: '#1e293b' },
  { name: 'Professional Black', primary: '#111827', secondary: '#374151' },
  { name: 'Elegant Green', primary: '#047857', secondary: '#064e3b' },
  { name: 'Modern Purple', primary: '#7c3aed', secondary: '#4c1d95' },
  { name: 'Minimal Grey', primary: '#4b5563', secondary: '#1f2937' },
];

export const RESUME_FONTS = [
  { name: 'Arial', cssFamily: 'Arial, sans-serif' },
  { name: 'Calibri', cssFamily: 'Calibri, sans-serif' },
  { name: 'Georgia', cssFamily: 'Georgia, serif' },
  { name: 'Helvetica', cssFamily: 'Helvetica, sans-serif' },
  { name: 'Times New Roman', cssFamily: "'Times New Roman', serif" },
  { name: 'Verdana', cssFamily: 'Verdana, sans-serif' },
];

export const SECTION_LABELS = {
  summary: 'Professional Summary',
  objective: 'Career Objective',
  experience: 'Work Experience',
  internships: 'Internships',
  volunteer: 'Volunteer Experience',
  education: 'Education',
  technicalSkills: 'Technical Skills',
  softSkills: 'Soft Skills',
  projects: 'Projects',
  certifications: 'Certifications',
  achievements: 'Achievements',
  languages: 'Languages',
  publications: 'Publications',
  references: 'References',
};
export const createDefaultSections = () => ({
  summary: true,
  experience: true,
  education: true,
  skills: true,
  projects: true,
  certifications: true,
});
