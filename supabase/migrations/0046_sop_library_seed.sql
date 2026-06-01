-- 0046_sop_library_seed.sql
--
-- Seed all data from sop_library_spec.md sections 6-8:
--   • 6 default roles
--   • 7 bootcamps with their full folder + module structure
--   • 50+ ongoing SOPs grouped by department
--   • 12 CEO Vault entries
--   • Pat as CEO team_member + placeholder seat per role
--
-- All link / video_url fields start NULL — Pat backfills via the
-- Phase 4 admin UI (or via a one-shot CSV import).
--
-- IMPORTANT: this migration is idempotent-ish — safe to re-run; it
-- only inserts rows that don't already exist (matched on natural keys
-- like name+department for SOPs, slug for bootcamps, email for members).

/* ── 1. Roles ────────────────────────────────────────────────────── */
insert into t50_sop_roles (name, department, bootcamp_name, visible_departments, offers, color, icon, invite_code)
values
  ('Media Buyer',            'marketing', 'Media Buyer Bootcamp',          array['marketing','creative'],                          array['ai_installation'],                  '#3b82f6', '📊', 'mb-001'),
  ('Phone Setter',           'sales',     'Phone Setter Bootcamp',         array['sales'],                                         array['ai_installation','coaching'],       '#8b5cf6', '📞', 'ps-001'),
  ('Closer',                 'sales',     'Closer Bootcamp',               array['sales'],                                         array['coaching'],                         '#f59e0b', '🎯', 'cl-001'),
  ('Content Creator',        'creative',  'Content Creator Bootcamp',      array['creative','marketing'],                          array['ai_installation'],                  '#ec4899', '🎬', 'cc-001'),
  ('Client Success Manager', 'client',    'CSM Bootcamp',                  array['client','ops'],                                  array['ai_installation','coaching'],       '#eab308', '💛', 'cs-001'),
  ('Director of Ops',        'ops',       'Director of Ops Bootcamp',      array['ops','sales','creative','client','marketing'],   array['ai_installation','coaching'],       '#6366f1', '⚙️', 'do-001')
on conflict do nothing;

/* ── 2. Bootcamps ────────────────────────────────────────────────── */
insert into t52_sop_bootcamps (name, slug, offer, role, department, description, ramp_up_days, icon, color, sort_order)
values
  ('Company Onboarding',           'company-onboarding',           'all',             'all',                       'ops',       'Foundation onboarding for every team member regardless of role.', 1,  '🟢', '#22c55e', 0),
  ('Media Buyer Bootcamp',         'media-buyer-bootcamp',         'ai_installation', 'Media Buyer',               'marketing', 'Complete media buying training for the AI Installation offer.',  30, '📊', '#3b82f6', 10),
  ('Phone Setter Bootcamp',        'phone-setter-bootcamp',        'coaching',        'Phone Setter',              'sales',     'Inbound + outbound qualification scripts and pipeline mgmt.',     14, '📞', '#8b5cf6', 20),
  ('Closer Bootcamp',              'closer-bootcamp',              'ai_installation', 'Closer',                    'sales',     'SPIN framework, objection handling, deal management.',            14, '🎯', '#f59e0b', 30),
  ('Content Creator Bootcamp',     'content-creator-bootcamp',     'ai_installation', 'Content Creator',           'creative',  'Long-form, short-form, and static content production.',           21, '🎬', '#ec4899', 40),
  ('CSM Bootcamp',                 'csm-bootcamp',                 'ai_installation', 'Client Success Manager',    'client',    'Client onboarding, performance reviews, churn prevention.',       21, '💛', '#eab308', 50),
  ('Director of Ops Bootcamp',     'director-of-ops-bootcamp',     'all',             'Director of Ops',           'ops',       'Cross-team systems, project tracking, automations.',              30, '⚙️', '#6366f1', 60)
on conflict (slug) do nothing;

/* ── 3. Bootcamp folders + modules ───────────────────────────────── */
-- Helper pattern: insert each folder, then its modules. We look up
-- bootcamps by slug and folders by (bootcamp_id, sort_order) so this
-- migration is robust to re-runs.

-- ── Company Onboarding (1 day, all roles)
with bc as (select id from t52_sop_bootcamps where slug = 'company-onboarding')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('01: General',            1),
  ('02: Tech Stack',         2),
  ('03: Industry Knowledge', 3),
  ('04: Product Knowledge',  4)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'company-onboarding')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  -- folder 1: General
  (1, 'Vision',                                     1, '8 min',  true),
  (1, 'Core Values',                                2, '12 min', true),
  (1, 'Mission',                                    3, '6 min',  true),
  (1, 'Pay Days & Paid Holidays',                   4, '5 min',  false),
  (1, 'Requesting & Tracking PTO',                  5, '4 min',  false),
  (1, 'How To Submit Anonymous Company Feedback',   6, '3 min',  false),
  (1, 'Agency Wiki',                                7, '10 min', false),
  -- folder 2: Tech Stack
  (2, 'Slack',                                      1, '8 min',  false),
  (2, 'Google Calendar',                            2, '5 min',  false),
  -- folder 3: Industry Knowledge
  (3, 'Services We Promote & Industry Lingo',       1, '15 min', true),
  (3, 'What Our Ideal Client Looks Like',           2, '10 min', true),
  (3, 'Market Research & Must Knows',               3, '12 min', true),
  -- folder 4: Product Knowledge
  (4, 'The Fulfilment System',                      1, '20 min', true)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── Media Buyer Bootcamp (30 days, AI Installation)
with bc as (select id from t52_sop_bootcamps where slug = 'media-buyer-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',          1),
  ('Process Mastery',       2),
  ('Campaign Setup',        3),
  ('Campaign Management',   4),
  ('Making Ad Creatives',   5),
  ('Facebook Guides',       6)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'media-buyer-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  -- Fundamentals
  (1, 'Ramp Up Process',                            1, '12 min', true),
  (1, 'Mission & Monthly Review',                   2, '8 min',  false),
  (1, 'Daily Workflow & Responsibilities',          3, '15 min', false),
  (1, 'Do''s and Don''ts',                          4, '10 min', true),
  (1, 'Computer Setup',                             5, '5 min',  false),
  (1, 'EOD Form',                                   6, '7 min',  true),
  -- Process Mastery
  (2, 'Client Ads Playbook',                        1, '25 min', true),
  (2, 'Finding Winning Ads / Offers',               2, '18 min', true),
  (2, 'Systems Overview',                           3, '20 min', false),
  (2, 'Campaign & Funnel Structure',                4, '15 min', false),
  (2, 'Advertising Guidelines (Andromeda)',         5, '12 min', true),
  -- Campaign Setup
  (3, 'New Campaign Setup',                         1, '30 min', false),
  (3, 'Backup Ad Accounts',                         2, '10 min', false),
  -- Campaign Management
  (4, 'Diagnosing & Fixing Campaign Constraints',   1, '20 min', false),
  (4, 'Approval Process (For Changes)',             2, '8 min',  false),
  (4, 'Testing Process',                            3, '15 min', false),
  (4, 'Reporting Campaigns',                        4, '10 min', true),
  (4, 'Live Ad Audits',                             5, '25 min', false),
  (4, 'Additional AI Tools',                        6, '12 min', true),
  (4, 'Communicating With Clients',                 7, '10 min', false),
  -- Making Ad Creatives
  (5, 'Image Ad Creation',                          1, '15 min', false),
  (5, 'AI Voiceover B-Roll Ads',                    2, '18 min', false),
  (5, 'Shared Screen AI Ads',                       3, '15 min', false),
  (5, 'Transformation AI Ads',                      4, '15 min', false),
  (5, 'Talking Head / Testimonial AI Ads',          5, '15 min', false),
  -- Facebook Guides
  (6, 'Fixing Common Facebook Issues',              1, '12 min', true),
  (6, 'New BM Setup Process',                       2, '10 min', true)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── Phone Setter Bootcamp (14 days, Coaching)
with bc as (select id from t52_sop_bootcamps where slug = 'phone-setter-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',          1),
  ('Scripts & Objections',  2),
  ('Advanced Techniques',   3)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'phone-setter-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  (1, 'Ramp Up Process',                            1, '10 min', true),
  (1, 'Mission & KPIs',                             2, '8 min',  false),
  (1, 'Daily Workflow',                             3, '12 min', false),
  (1, 'CRM & Pipeline Management',                  4, '15 min', false),
  (2, 'Cold Call Script',                           1, '20 min', true),
  (2, 'Warm Lead Script',                           2, '15 min', true),
  (2, 'Common Objections',                          3, '18 min', true),
  (2, 'Tonality & Pacing',                          4, '10 min', true),
  (3, 'Speed-to-Lead Framework',                    1, '12 min', false),
  (3, 'Follow-Up Sequences',                        2, '15 min', false),
  (3, 'Call Reviews & Coaching',                    3, '20 min', false),
  (3, 'Booking Rate Optimization',                  4, '10 min', false)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── Closer Bootcamp (14 days, AI Installation)
with bc as (select id from t52_sop_bootcamps where slug = 'closer-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',          1),
  ('Closing Framework',     2),
  ('Advanced & Deal Mgmt',  3)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'closer-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  (1, 'Closer Role Overview',                       1, '12 min', true),
  (1, 'Pipeline & CRM',                             2, '15 min', false),
  (1, 'Daily Workflow',                             3, '10 min', false),
  (2, 'The SPIN Framework',                         1, '25 min', true),
  (2, 'Pricing Presentation',                       2, '15 min', false),
  (2, 'Objection Handling Masterclass',             3, '30 min', true),
  (2, 'The Close Sequence',                         4, '20 min', true),
  (3, 'Follow-Up Strategy',                         1, '12 min', false),
  (3, 'Deal Negotiation',                           2, '18 min', false),
  (3, 'Call Reviews',                               3, '15 min', false)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── Content Creator Bootcamp (21 days, AI Installation)
with bc as (select id from t52_sop_bootcamps where slug = 'content-creator-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',  1),
  ('Production',    2)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'content-creator-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  (1, 'Content Strategy Overview',                  1, '15 min', true),
  (1, 'Brand Voice & Guidelines',                   2, '10 min', false),
  (1, 'Content Calendar & Scheduling',              3, '12 min', false),
  (2, 'YouTube Long-Form',                          1, '25 min', false),
  (2, 'Short-Form Clips',                           2, '20 min', false),
  (2, 'Carousels & Static Posts',                   3, '15 min', false),
  (2, 'Instagram Stories & Reels',                  4, '12 min', false)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── CSM Bootcamp (21 days, AI Installation)
with bc as (select id from t52_sop_bootcamps where slug = 'csm-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',       1),
  ('Client Management',  2)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'csm-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  (1, 'CSM Role & KPIs',                            1, '10 min', true),
  (1, 'Client Onboarding Process',                  2, '20 min', false),
  (1, 'Communication Cadence',                      3, '12 min', false),
  (2, 'Performance Reviews',                        1, '15 min', false),
  (2, 'Escalation Process',                         2, '10 min', false),
  (2, 'Churn Prevention',                           3, '18 min', true),
  (2, 'Upsell Opportunities',                       4, '12 min', false)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

-- ── Director of Ops Bootcamp (30 days, all)
with bc as (select id from t52_sop_bootcamps where slug = 'director-of-ops-bootcamp')
insert into t53_sop_bootcamp_folders (bootcamp_id, name, sort_order)
select bc.id, name, ord from bc, (values
  ('Fundamentals',  1),
  ('Processes',     2)
) as f(name, ord)
on conflict do nothing;

with f as (select fl.id, fl.sort_order from t53_sop_bootcamp_folders fl
           join t52_sop_bootcamps bc on bc.id = fl.bootcamp_id
           where bc.slug = 'director-of-ops-bootcamp')
insert into t54_sop_bootcamp_modules (folder_id, name, sort_order, video_duration, is_static)
select f.id, m.name, m.ord, m.dur, m.static from f, (values
  (1, 'Ops Role & Responsibilities',                1, '12 min', true),
  (1, 'Systems & Tools Overview',                   2, '20 min', false),
  (1, 'Client Onboarding Backend',                  3, '15 min', false),
  (2, 'Project Tracking & Reporting',               1, '15 min', false),
  (2, 'Team Management',                            2, '12 min', false),
  (2, 'Automations & AI Tools',                     3, '18 min', false)
) as m(folder_order, name, ord, dur, static)
where f.sort_order = m.folder_order
on conflict do nothing;

/* ── 4. Ongoing SOPs (the flat directory) ────────────────────────── */
insert into t56_sop_ongoing (name, position, department, offer, link_type, software)
values
  -- CEO SOPs
  ('Admin Interface',                              'CEO',                      'ceo',        'all',             'loom',       'Airtable'),
  ('Client Sales Interface',                       'CEO',                      'ceo',        'all',             'loom',       'Airtable'),
  ('Strategic Planning Template',                  'CEO',                      'ceo',        'all',             'google_doc', 'Google Docs'),
  ('Financial Reporting',                          'CEO',                      'ceo',        'all',             'google_doc', 'Google Sheets'),

  -- Ops SOPs
  ('Offboarding Media Buyers',                     'Director of Ops',          'ops',        'ai_installation', 'loom',       'Telegram'),
  ('How to Create a Media Buyer Account',          'Director of Ops',          'ops',        'ai_installation', 'loom',       'Telegram'),
  ('Welcome Card (Etsy)',                          'Director of Ops',          'ops',        'all',             'google_doc', 'Etsy'),
  ('Client Feedback Forms',                        'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('Updating Follower Counts',                     'Director of Ops',          'ops',        'all',             'google_doc', 'Airtable'),
  ('How to Create an SOP',                         'Director of Ops',          'ops',        'all',             'loom',       'Telegram'),
  ('Off-Boarding Clients',                         'Director of Ops',          'ops',        'all',             'google_doc', null),
  ('How to Create a New Campaign',                 'Director of Ops',          'ops',        'ai_installation', 'loom',       'Ingage'),
  ('CPC/CPF/CPV Tracking',                         'Director of Ops',          'ops',        'ai_installation', 'google_doc', 'Google Sheets'),
  ('Operations Interface',                         'Director of Ops',          'ops',        'all',             'loom',       'Airtable'),
  ('Media Buying SOP',                             'Director of Ops',          'ops',        'ai_installation', 'loom',       'Telegram'),
  ('Thread Carousel File Prep',                    'Director of Ops',          'ops',        'all',             'google_doc', 'Google Sheets'),
  ('EOW Report',                                   'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('Onboarding Process',                           'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('Hat Ordering',                                 'Director of Ops',          'ops',        'all',             'google_doc', 'Etsy'),
  ('Adding/Updating SOPs to Airtable',             'Director of Ops',          'ops',        'all',             'loom',       'Airtable'),
  ('Adding Client Slack Channels',                 'Director of Ops',          'ops',        'all',             'loom',       'Airtable'),
  ('Outage Messages (Client Comms)',               'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('SOP: Adding Setters and Closers',              'Director of Ops',          'ops',        'all',             'loom',       'Airtable'),
  ('Client Communication SOP',                     'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('MoreLogin Playbook',                           'Director of Ops',          'ops',        'ai_installation', 'google_doc', null),
  ('Slack Workflow SOP',                           'Director of Ops',          'ops',        'all',             'google_doc', 'Slack'),
  ('Change Reporting/QC Process',                  'Director of Ops',          'ops',        'all',             'loom',       'Airtable'),
  ('Keeping Track of Media Accounts',              'Director of Ops',          'ops',        'ai_installation', 'google_doc', 'Telegram'),
  ('How to Create an SOP with AI',                 null,                       'ops',        'all',             'google_doc', null),

  -- Creative SOPs
  ('LinkedIn Content Process',                     'Social Media Manager',     'creative',   'all',             'loom',       'Telegram'),
  ('How to Use the Ingage Platform',               'Social Media Manager',     'creative',   'all',             'loom',       'Ingage'),
  ('Weekly Client Reports',                        'Social Media Manager',     'creative',   'all',             'google_doc', 'Slack'),
  ('KPI Tracker Updating',                         'Social Media Manager',     'creative',   'all',             'google_doc', 'Google Sheets'),
  ('X API Issues & Troubleshooting',               'Copywriter',               'creative',   'all',             'google_doc', 'Slack'),
  ('Content Interface',                            'Creative Director',        'creative',   'all',             'loom',       'Airtable'),
  ('LinkedIn Account Management',                  'Creative Director',        'creative',   'all',             'google_doc', 'LinkedIn'),
  ('Client Churn AAR',                             'Creative Director',        'creative',   'all',             'loom',       'Airtable'),
  ('SMM Role Playbook',                            'Social Media Manager',     'creative',   'all',             'google_doc', null),
  ('Thread Carousel Posting',                      'Social Media Manager',     'creative',   'all',             'loom',       'Canva'),

  -- Sales SOPs
  ('Lead Qualification Checklist',                 'Phone Setter',             'sales',      'coaching',        'google_doc', 'GHL'),
  ('CRM Pipeline Stages',                          'Closer',                   'sales',      'ai_installation', 'google_doc', 'GHL'),
  ('Payment Plan Options',                         'Closer',                   'sales',      'all',             'google_doc', 'Stripe'),
  ('IG DM Scripts',                                'IG DM Setter',             'sales',      'coaching',        'google_doc', 'Instagram'),

  -- Client SOPs
  ('Client Onboarding Checklist',                  'Client Success Manager',   'client',     'all',             'google_doc', 'GHL'),
  ('Weekly Performance Review Template',           'Client Success Manager',   'client',     'all',             'google_doc', 'Google Docs'),
  ('Churn Risk Indicators',                        'Client Success Manager',   'client',     'all',             'google_doc', 'Slack'),

  -- Marketing SOPs
  ('AI Prompt Library for Ad Copy',                'Media Buyer',              'marketing',  'ai_installation', 'google_doc', 'ChatGPT'),
  ('AI Creative Asset Generator',                  'Media Buyer',              'marketing',  'ai_installation', 'google_doc', 'Midjourney'),
  ('Offer Research AI Prompts',                    'Media Buyer',              'marketing',  'ai_installation', 'google_doc', 'ChatGPT')
on conflict do nothing;

/* ── 5. CEO Vault ────────────────────────────────────────────────── */
insert into t57_sop_ceo_vault (name, category, link_type, sort_order)
values
  ('Strategic Planning & OKRs',           'Strategy', 'google_doc', 1),
  ('Financial SOPs — P&L',                'Finance',  'google_doc', 2),
  ('Financial SOPs — Compensation',       'Finance',  'google_doc', 3),
  ('Hiring & Firing Playbook',            'HR',       'google_doc', 4),
  ('Hiring & Screening Process',          'HR',       'google_doc', 5),
  ('Event Planning Playbook',             'Events',   'google_doc', 6),
  ('Client Pricing Strategy',             'Strategy', 'google_doc', 7),
  ('Investor & Board Deck',               'Strategy', 'google_doc', 8),
  ('Team Performance Scorecards',         'HR',       'google_doc', 9),
  ('AI Agent Build Notes',                'Product',  'google_doc', 10),
  ('Partner & Affiliate Deals',           'Strategy', 'google_doc', 11),
  ('Ops & AI Systems Overview',           'Product',  'google_doc', 12)
on conflict do nothing;

/* ── 6. Team members — Pat + one demo seat per role ──────────── */
-- Demo seats power the role-switcher (Phase 3+). Real team members
-- come in via the Phase 4 invite flow and replace these placeholders.
insert into t51_sop_team_members (name, email, role_id, user_type, status, avatar)
values
  ('Pat Donovan',         'pat@acme.example.com',                           null, 'ceo',         'active', '👑')
on conflict (email) do nothing;

insert into t51_sop_team_members (name, email, role_id, user_type, status, avatar)
select demo.name, demo.email, r.id, 'team_member', 'active', demo.avatar
from t50_sop_roles r
join (values
  ('Media Buyer',            'demo-media-buyer@acme.example.com',          'Marcus Reed',     '📊'),
  ('Phone Setter',           'demo-phone-setter@acme.example.com',         'Priya Setter',    '📞'),
  ('Closer',                 'demo-closer@acme.example.com',               'Carlos Closer',   '🎯'),
  ('Content Creator',        'demo-content-creator@acme.example.com',      'Cori Creator',    '🎬'),
  ('Client Success Manager', 'demo-csm@acme.example.com',                  'Charlie Success', '💛'),
  ('Director of Ops',        'demo-director-of-ops@acme.example.com',      'Devon Ops',       '⚙️')
) as demo(role_name, email, name, avatar) on demo.role_name = r.name
on conflict (email) do nothing;
