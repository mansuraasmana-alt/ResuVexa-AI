import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  db,
  initDatabase,
  hashPassword,
  verifyPassword,
  calculateProfileCompletion,
} from './server/db.ts';
import {
  AuthRequest,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireAdmin,
  hasAnyAdmin,
  hashToken,
} from './server/auth.ts';
import { extractResumeText } from './server/parseDoc.ts';
import { generateResumeDocx } from './server/exportDocx.ts';
import {
  aiResumeAssist,
  aiAnalyzeATS,
  aiMatchJobDescription,
  aiJobReadiness,
  aiCareerChat,
  aiProjectToResume,
  aiTruthChecker,
  aiSkillGap,
  aiStartMockInterview,
  aiEvaluateMockInterview,
  aiCareerGrowth,
} from './server/ai.ts';
import { createDefaultDesign, createDefaultSections, RESUME_TEMPLATES } from './src/data/templates.ts';
import { PricingPlanConfig, ResumeRecord } from './src/types.ts';

dotenv.config();
initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function logError(route: string, err: unknown, userId = '') {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[${route}]`, message);
  try {
    db.prepare('INSERT INTO error_logs (id, route, message, user_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
      `err-${crypto.randomUUID()}`,
      route,
      message.slice(0, 500),
      userId,
      new Date().toISOString()
    );
  } catch {
    // ignore logging error
  }
}

function getPlanConfig(planId: string): PricingPlanConfig {
  const row = db.prepare('SELECT * FROM pricing_plans WHERE id = ?').get(planId) as Record<string, unknown> | undefined;
  if (!row) {
    const fallback = db.prepare("SELECT * FROM pricing_plans WHERE id = 'free'").get() as Record<string, unknown>;
    return {
      id: 'free',
      name: String(fallback.name),
      audience: String(fallback.audience),
      priceMonthly: Number(fallback.price_monthly),
      priceAnnual: Number(fallback.price_annual),
      description: String(fallback.description),
      features: JSON.parse(String(fallback.features_json)),
      limits: JSON.parse(String(fallback.limits_json)),
    };
  }
  return {
    id: row.id as PricingPlanConfig['id'],
    name: String(row.name),
    audience: String(row.audience),
    priceMonthly: Number(row.price_monthly),
    priceAnnual: Number(row.price_annual),
    description: String(row.description),
    features: JSON.parse(String(row.features_json)),
    limits: JSON.parse(String(row.limits_json)),
  };
}

function resumeRowToRecord(row: Record<string, unknown>): ResumeRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    targetRole: String(row.target_role || ''),
    templateId: String(row.template_id),
    shareToken: row.share_token ? String(row.share_token) : null,
    isShared: Boolean(row.is_shared),
    personal: JSON.parse(String(row.personal_json)),
    sections: JSON.parse(String(row.sections_json)),
    design: JSON.parse(String(row.design_json)),
    versionNumber: Number(row.version_number || 1),
    parentResumeId: row.parent_resume_id ? String(row.parent_resume_id) : null,
    updatedAt: String(row.updated_at),
    createdAt: String(row.created_at),
  };
}

function resumeRecordToPlainText(resume: ResumeRecord): string {
  const p = resume.personal;
  const s = resume.sections;
  const lines: string[] = [
    `${p.fullName} — ${p.professionalTitle}`,
    [p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio].filter(Boolean).join(' | '),
  ];
  if (s.summary) lines.push(`SUMMARY:\n${s.summary}`);
  if (s.objective) lines.push(`OBJECTIVE:\n${s.objective}`);
  if (s.experience.length) {
    lines.push(
      'EXPERIENCE:\n' +
        s.experience
          .map((e) => `${e.role} at ${e.company} (${e.startDate} - ${e.current ? 'Present' : e.endDate})\n${e.bullets.join('\n')}`)
          .join('\n')
    );
  }
  if (s.internships.length) {
    lines.push(
      'INTERNSHIPS:\n' +
        s.internships
          .map((e) => `${e.role} at ${e.company} (${e.startDate} - ${e.endDate})\n${e.bullets.join('\n')}`)
          .join('\n')
    );
  }
  if (s.projects.length) {
    lines.push(
      'PROJECTS:\n' +
        s.projects.map((pr) => `${pr.name} (${pr.technologies}): ${pr.description}\n${pr.bullets.join('\n')}`).join('\n')
    );
  }
  if (s.technicalSkills.length) lines.push(`TECHNICAL SKILLS: ${s.technicalSkills.join(', ')}`);
  if (s.softSkills.length) lines.push(`SOFT SKILLS: ${s.softSkills.join(', ')}`);
  if (s.education.length) {
    lines.push(
      'EDUCATION:\n' +
        s.education.map((ed) => `${ed.degree} ${ed.field} — ${ed.institution} (${ed.startDate}-${ed.endDate}) ${ed.grade}`).join('\n')
    );
  }
  if (s.certifications.length) {
    lines.push('CERTIFICATIONS:\n' + s.certifications.map((c) => `${c.name} - ${c.issuer} (${c.date})`).join('\n'));
  }
  if (s.achievements.length) lines.push(`ACHIEVEMENTS:\n${s.achievements.join('\n')}`);
  if (s.languages.length) lines.push(`LANGUAGES: ${s.languages.map((l) => `${l.name} (${l.proficiency})`).join(', ')}`);
  return lines.join('\n\n');
}

// Health & Pricing
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'ResuVexa AI' });
});

app.get('/api/pricing', (_req, res) => {
  const rows = db.prepare('SELECT * FROM pricing_plans ORDER BY price_monthly ASC').all() as Record<string, unknown>[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      audience: r.audience,
      priceMonthly: Number(r.price_monthly),
      priceAnnual: Number(r.price_annual),
      description: r.description,
      features: JSON.parse(String(r.features_json)),
      limits: JSON.parse(String(r.limits_json)),
    }))
  );
});

// Auth routes
app.post('/api/auth/signup', (req, res) => {
  try {
    const { fullName, email, phone, password } = req.body || {};
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const userId = `usr-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO users (id, full_name, email, phone, password_hash, role, email_verified, plan, language, avatar_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'user', 0, 'free', 'en', '', ?, ?)
    `).run(userId, fullName.trim(), normalizedEmail, String(phone || '').trim(), hashPassword(password), now, now);

    db.prepare(`
      INSERT INTO user_profiles (user_id, headline, location, linkedin, github, portfolio, summary, education_json, experience_json, technical_skills_json, soft_skills_json, projects_json, certifications_json, languages_json, completion_pct, updated_at)
      VALUES (?, '', '', '', '', '', '', '[]', '[]', '[]', '[]', '[]', '[]', '[]', 0, ?)
    `).run(userId, now);

    db.prepare(`
      INSERT INTO subscriptions (id, user_id, plan, billing_cycle, status, price_usd, started_at, updated_at)
      VALUES (?, ?, 'free', 'monthly', 'active', 0, ?, ?)
    `).run(`sub-${crypto.randomUUID()}`, userId, now, now);

    // Create initial verification OTP
    const otpCode = String(crypto.randomInt(100000, 999999));
    db.prepare(`
      INSERT INTO otp_tokens (id, email, purpose, code_hash, expires_at, used, created_at)
      VALUES (?, ?, 'verify_email', ?, ?, 0, ?)
    `).run(
      `otp-${crypto.randomUUID()}`,
      normalizedEmail,
      hashToken(otpCode),
      new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      now
    );

    db.prepare(`
      INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at)
      VALUES (?, ?, ?, ?, 'info', 0, ?)
    `).run(
      `notif-${crypto.randomUUID()}`,
      userId,
      'Welcome to ResuVexa AI',
      'Complete your master profile and create your first ATS-optimized resume.',
      now
    );

    const { token } = createSession(userId, true);
    setSessionCookie(res, req, token, true);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    res.status(201).json({
      token,
      verificationOtpPreview: otpCode,
      user: {
        id: userRow.id,
        fullName: userRow.full_name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        emailVerified: Boolean(userRow.email_verified),
        plan: userRow.plan,
        language: userRow.language,
        avatarUrl: userRow.avatar_url,
        createdAt: userRow.created_at,
      },
    });
  } catch (err) {
    logError('/api/auth/signup', err);
    res.status(500).json({ error: 'Unable to create account right now.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password, rememberMe } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase()) as
      | Record<string, unknown>
      | undefined;

    if (!row || !verifyPassword(String(password), String(row.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const remember = Boolean(rememberMe);
    const { token } = createSession(String(row.id), remember);
    setSessionCookie(res, req, token, remember);

    res.json({
      token,
      user: {
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        role: row.role,
        emailVerified: Boolean(row.email_verified),
        plan: row.plan,
        language: row.language,
        avatarUrl: row.avatar_url,
        createdAt: row.created_at,
      },
    });
  } catch (err) {
    logError('/api/auth/login', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

app.post('/api/auth/demo', (req, res) => {
  try {
    const row = db.prepare("SELECT * FROM users WHERE email = 'demo@resuvexa.ai'").get() as Record<string, unknown> | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Demo account is unavailable.' });
    }
    const { token } = createSession(String(row.id), true);
    setSessionCookie(res, req, token, true);
    res.json({
      token,
      user: {
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        role: row.role,
        emailVerified: Boolean(row.email_verified),
        plan: row.plan,
        language: row.language,
        avatarUrl: row.avatar_url,
        createdAt: row.created_at,
      },
    });
  } catch (err) {
    logError('/api/auth/demo', err);
    res.status(500).json({ error: 'Unable to launch demo session.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res) => {
  if (req.sessionId) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/send-otp', (req, res) => {
  try {
    const { email, purpose } = req.body || {};
    if (!email || !['verify_email', 'reset_password'].includes(purpose)) {
      return res.status(400).json({ error: 'Valid email and OTP purpose are required.' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (!userRow) {
      return res.status(404).json({ error: 'No account found with that email address.' });
    }

    const code = String(crypto.randomInt(100000, 999999));
    db.prepare(`
      INSERT INTO otp_tokens (id, email, purpose, code_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(
      `otp-${crypto.randomUUID()}`,
      normalizedEmail,
      purpose,
      hashToken(code),
      new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      new Date().toISOString()
    );

    res.json({
      ok: true,
      message: 'Verification OTP generated. Use the preview code shown below to complete verification.',
      otpPreview: code,
    });
  } catch (err) {
    logError('/api/auth/send-otp', err);
    res.status(500).json({ error: 'Failed to generate OTP.' });
  }
});

app.post('/api/auth/verify-email', (req, res) => {
  try {
    const { email, code } = req.body || {};
    if (!email || !code) {
      return res.status(400).json({ error: 'Email and 6-digit verification code are required.' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const otpRow = db
      .prepare(
        "SELECT * FROM otp_tokens WHERE email = ? AND purpose = 'verify_email' AND used = 0 ORDER BY created_at DESC LIMIT 1"
      )
      .get(normalizedEmail) as Record<string, unknown> | undefined;

    if (!otpRow || otpRow.code_hash !== hashToken(String(code).trim())) {
      return res.status(400).json({ error: 'Invalid verification code.' });
    }
    if (new Date(String(otpRow.expires_at)).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
    }

    db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(String(otpRow.id));
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE email = ?').run(
      new Date().toISOString(),
      normalizedEmail
    );

    res.json({ ok: true });
  } catch (err) {
    logError('/api/auth/verify-email', err);
    res.status(500).json({ error: 'Email verification failed.' });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const { email, code, newPassword } = req.body || {};
    if (!email || !code || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Email, valid OTP code, and new password (8+ chars) are required.' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const otpRow = db
      .prepare(
        "SELECT * FROM otp_tokens WHERE email = ? AND purpose = 'reset_password' AND used = 0 ORDER BY created_at DESC LIMIT 1"
      )
      .get(normalizedEmail) as Record<string, unknown> | undefined;

    if (!otpRow || otpRow.code_hash !== hashToken(String(code).trim())) {
      return res.status(400).json({ error: 'Invalid reset OTP code.' });
    }
    if (new Date(String(otpRow.expires_at)).getTime() < Date.now()) {
      return res.status(400).json({ error: 'OTP code expired. Please request a new one.' });
    }

    db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(String(otpRow.id));
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE email = ?').run(
      hashPassword(String(newPassword)),
      new Date().toISOString(),
      normalizedEmail
    );

    res.json({ ok: true });
  } catch (err) {
    logError('/api/auth/reset-password', err);
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

app.post('/api/auth/change-password', requireAuth, (req: AuthRequest, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Current password and new password (8+ chars) are required.' });
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
    if (!verifyPassword(String(currentPassword), row.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(String(newPassword)),
      new Date().toISOString(),
      req.user!.id
    );
    res.json({ ok: true });
  } catch (err) {
    logError('/api/auth/change-password', err, req.user?.id);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

app.get('/api/auth/admin-status', requireAuth, (_req, res) => {
  const envConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const claimedHashRow = db.prepare("SELECT value FROM app_config WHERE key = 'admin_passcode_hash'").get();
  res.json({
    hasAdmin: hasAnyAdmin(),
    passcodeConfigured: envConfigured || Boolean(claimedHashRow),
  });
});

app.post('/api/auth/claim-admin', requireAuth, (req: AuthRequest, res) => {
  try {
    const { passcode } = req.body || {};
    if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 6) {
      return res.status(400).json({ error: 'Passcode must be at least 6 characters.' });
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      if (passcode.trim() !== envPasscode) {
        return res.status(403).json({ error: 'Invalid administrator passcode.' });
      }
    } else {
      const existingHash = db.prepare("SELECT value FROM app_config WHERE key = 'admin_passcode_hash'").get() as
        | { value: string }
        | undefined;
      if (!existingHash) {
        // First-run bootstrap: store hashed passcode and promote current user
        db.prepare("INSERT INTO app_config (key, value) VALUES ('admin_passcode_hash', ?)").run(
          hashPassword(passcode.trim())
        );
      } else if (!verifyPassword(passcode.trim(), existingHash.value)) {
        return res.status(403).json({ error: 'Invalid administrator passcode.' });
      }
    }

    db.prepare("UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      req.user!.id
    );
    res.json({ ok: true, role: 'admin' });
  } catch (err) {
    logError('/api/auth/claim-admin', err, req.user?.id);
    res.status(500).json({ error: 'Unable to activate admin role.' });
  }
});

// Profile & Account Settings
app.get('/api/profile', requireAuth, (req: AuthRequest, res) => {
  const row = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.id) as Record<string, unknown> | undefined;
  if (!row) {
    return res.json({
      userId: req.user!.id,
      headline: '',
      location: '',
      linkedin: '',
      github: '',
      portfolio: '',
      summary: '',
      education: [],
      experience: [],
      technicalSkills: [],
      softSkills: [],
      projects: [],
      certifications: [],
      languages: [],
      completionPct: 0,
      updatedAt: new Date().toISOString(),
    });
  }
  res.json({
    userId: String(row.user_id),
    headline: String(row.headline || ''),
    location: String(row.location || ''),
    linkedin: String(row.linkedin || ''),
    github: String(row.github || ''),
    portfolio: String(row.portfolio || ''),
    summary: String(row.summary || ''),
    education: JSON.parse(String(row.education_json || '[]')),
    experience: JSON.parse(String(row.experience_json || '[]')),
    technicalSkills: JSON.parse(String(row.technical_skills_json || '[]')),
    softSkills: JSON.parse(String(row.soft_skills_json || '[]')),
    projects: JSON.parse(String(row.projects_json || '[]')),
    certifications: JSON.parse(String(row.certifications_json || '[]')),
    languages: JSON.parse(String(row.languages_json || '[]')),
    completionPct: Number(row.completion_pct || 0),
    updatedAt: String(row.updated_at),
  });
});

app.put('/api/profile', requireAuth, (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const now = new Date().toISOString();

    if (typeof body.fullName === 'string' || typeof body.phone === 'string' || typeof body.language === 'string' || typeof body.avatarUrl === 'string') {
      db.prepare(`
        UPDATE users
        SET full_name = COALESCE(?, full_name),
            phone = COALESCE(?, phone),
            language = COALESCE(?, language),
            avatar_url = COALESCE(?, avatar_url),
            updated_at = ?
        WHERE id = ?
      `).run(
        typeof body.fullName === 'string' ? body.fullName.trim() : null,
        typeof body.phone === 'string' ? body.phone.trim() : null,
        body.language === 'ta' || body.language === 'en' ? body.language : null,
        typeof body.avatarUrl === 'string' ? body.avatarUrl : null,
        now,
        req.user!.id
      );
    }

    const education = Array.isArray(body.education) ? body.education : [];
    const experience = Array.isArray(body.experience) ? body.experience : [];
    const technicalSkills = Array.isArray(body.technicalSkills) ? body.technicalSkills : [];
    const softSkills = Array.isArray(body.softSkills) ? body.softSkills : [];
    const projects = Array.isArray(body.projects) ? body.projects : [];
    const certifications = Array.isArray(body.certifications) ? body.certifications : [];
    const languages = Array.isArray(body.languages) ? body.languages : [];

    const completionPct = calculateProfileCompletion({
      headline: String(body.headline || ''),
      location: String(body.location || ''),
      summary: String(body.summary || ''),
      education,
      experience,
      technicalSkills,
      projects,
      certifications,
    });

    db.prepare(`
      INSERT INTO user_profiles (
        user_id, headline, location, linkedin, github, portfolio, summary,
        education_json, experience_json, technical_skills_json, soft_skills_json,
        projects_json, certifications_json, languages_json, completion_pct, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        headline = excluded.headline,
        location = excluded.location,
        linkedin = excluded.linkedin,
        github = excluded.github,
        portfolio = excluded.portfolio,
        summary = excluded.summary,
        education_json = excluded.education_json,
        experience_json = excluded.experience_json,
        technical_skills_json = excluded.technical_skills_json,
        soft_skills_json = excluded.soft_skills_json,
        projects_json = excluded.projects_json,
        certifications_json = excluded.certifications_json,
        languages_json = excluded.languages_json,
        completion_pct = excluded.completion_pct,
        updated_at = excluded.updated_at
    `).run(
      req.user!.id,
      String(body.headline || ''),
      String(body.location || ''),
      String(body.linkedin || ''),
      String(body.github || ''),
      String(body.portfolio || ''),
      String(body.summary || ''),
      JSON.stringify(education),
      JSON.stringify(experience),
      JSON.stringify(technicalSkills),
      JSON.stringify(softSkills),
      JSON.stringify(projects),
      JSON.stringify(certifications),
      JSON.stringify(languages),
      completionPct,
      now
    );

    res.json({ ok: true, completionPct });
  } catch (err) {
    logError('/api/profile', err, req.user?.id);
    res.status(500).json({ error: 'Failed to save profile.' });
  }
});

app.delete('/api/account', requireAuth, (req: AuthRequest, res) => {
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    logError('/api/account', err, req.user?.id);
    res.status(500).json({ error: 'Unable to delete account.' });
  }
});

// Dashboard summary
app.get('/api/dashboard', requireAuth, (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const profileRow = db.prepare('SELECT completion_pct FROM user_profiles WHERE user_id = ?').get(userId) as
      | { completion_pct: number }
      | undefined;
    const resumeRows = db
      .prepare('SELECT * FROM resumes WHERE user_id = ? ORDER BY updated_at DESC LIMIT 6')
      .all(userId) as Record<string, unknown>[];
    const atsRows = db
      .prepare('SELECT * FROM ats_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 5')
      .all(userId) as Record<string, unknown>[];
    const appRows = db
      .prepare('SELECT * FROM job_applications WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as Record<string, unknown>[];
    const readinessRow = db
      .prepare('SELECT readiness_score, target_role, created_at FROM skill_assessments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(userId) as { readiness_score: number; target_role: string; created_at: string } | undefined;
    const notifRows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(userId) as Record<string, unknown>[];

    const appStats = {
      total: appRows.length,
      applied: appRows.filter((a) => a.status === 'Applied').length,
      shortlisted: appRows.filter((a) => a.status === 'Shortlisted').length,
      interview: appRows.filter((a) => a.status === 'Interview').length,
      selected: appRows.filter((a) => a.status === 'Selected').length,
      rejected: appRows.filter((a) => a.status === 'Rejected').length,
    };

    const todayStr = new Date().toISOString().slice(0, 10);
    const upcomingInterviews = appRows
      .filter((a) => a.interview_date && String(a.interview_date) >= todayStr && a.status !== 'Rejected')
      .map((a) => ({
        id: a.id,
        companyName: a.company_name,
        jobTitle: a.job_title,
        interviewDate: a.interview_date,
        notes: a.notes,
      }));

    res.json({
      profileCompletion: profileRow?.completion_pct ?? 0,
      jobReadinessScore: readinessRow?.readiness_score ?? null,
      jobReadinessRole: readinessRow?.target_role ?? null,
      recentResumes: resumeRows.map(resumeRowToRecord),
      recentAtsReports: atsRows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        resumeId: r.resume_id,
        fileName: r.file_name,
        overallScore: r.overall_score,
        categoryScores: JSON.parse(String(r.category_scores_json)),
        strengths: JSON.parse(String(r.strengths_json)),
        weaknesses: JSON.parse(String(r.weaknesses_json)),
        missingKeywords: JSON.parse(String(r.missing_keywords_json)),
        recommendations: JSON.parse(String(r.recommendations_json)),
        beforeAfter: JSON.parse(String(r.before_after_json)),
        createdAt: r.created_at,
      })),
      appStats,
      upcomingInterviews,
      notifications: notifRows.map((n) => ({
        id: n.id,
        userId: n.user_id,
        title: n.title,
        message: n.message,
        type: n.type,
        isRead: Boolean(n.is_read),
        createdAt: n.created_at,
      })),
    });
  } catch (err) {
    logError('/api/dashboard', err, req.user?.id);
    res.status(500).json({ error: 'Failed to load dashboard data.' });
  }
});

// Resumes CRUD + Duplicate + Share + DOCX Export
app.get('/api/resumes', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM resumes WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json(rows.map(resumeRowToRecord));
});

app.post('/api/resumes', requireAuth, (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    const currentCount = (
      db.prepare('SELECT COUNT(*) as c FROM resumes WHERE user_id = ?').get(req.user!.id) as { c: number }
    ).c;

    if (currentCount >= planCfg.limits.maxResumes) {
      return res.status(403).json({
        error: `Your ${planCfg.name} plan allows up to ${planCfg.limits.maxResumes} saved resumes. Upgrade to Pro or Premium for more versions.`,
      });
    }

    const body = req.body || {};
    const templateId = String(body.templateId || 'tpl-professional-1');
    const tpl = RESUME_TEMPLATES.find((t) => t.id === templateId);
    if (tpl && tpl.tier !== 'free' && !planCfg.limits.allTemplates) {
      return res.status(403).json({
        error: `Template "${tpl.name}" requires Pro or Premium. Select a Free template or upgrade your plan.`,
      });
    }

    // Pull defaults from Master Profile if personal/sections omitted
    const profileRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;

    const defaultPersonal = {
      fullName: req.user!.fullName,
      professionalTitle: body.targetRole || (profileRow ? String(profileRow.headline || '') : ''),
      email: req.user!.email,
      phone: req.user!.phone,
      location: profileRow ? String(profileRow.location || '') : '',
      linkedin: profileRow ? String(profileRow.linkedin || '') : '',
      github: profileRow ? String(profileRow.github || '') : '',
      portfolio: profileRow ? String(profileRow.portfolio || '') : '',
      photoUrl: '',
    };

    const defaultSections = createDefaultSections();
    if (profileRow && body.prefillFromProfile !== false) {
      defaultSections.summary = String(profileRow.summary || '');
      defaultSections.education = JSON.parse(String(profileRow.education_json || '[]'));
      defaultSections.experience = JSON.parse(String(profileRow.experience_json || '[]'));
      defaultSections.technicalSkills = JSON.parse(String(profileRow.technical_skills_json || '[]'));
      defaultSections.softSkills = JSON.parse(String(profileRow.soft_skills_json || '[]'));
      defaultSections.projects = JSON.parse(String(profileRow.projects_json || '[]'));
      defaultSections.certifications = JSON.parse(String(profileRow.certifications_json || '[]'));
      defaultSections.languages = JSON.parse(String(profileRow.languages_json || '[]'));
    }

    const now = new Date().toISOString();
    const id = `res-${crypto.randomUUID()}`;
    const personal = body.personal || defaultPersonal;
    const sections = body.sections || defaultSections;
    const design = body.design || createDefaultDesign(templateId);

    db.prepare(`
      INSERT INTO resumes (id, user_id, title, target_role, template_id, share_token, is_shared, personal_json, sections_json, design_json, version_number, parent_resume_id, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      String(body.title || 'Untitled Resume'),
      String(body.targetRole || ''),
      templateId,
      JSON.stringify(personal),
      JSON.stringify(sections),
      JSON.stringify(design),
      Number(body.versionNumber || 1),
      body.parentResumeId ? String(body.parentResumeId) : null,
      now,
      now
    );

    const created = db.prepare('SELECT * FROM resumes WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(resumeRowToRecord(created));
  } catch (err) {
    logError('/api/resumes POST', err, req.user?.id);
    res.status(500).json({ error: 'Failed to create resume.' });
  }
});

app.put('/api/resumes/:id', requireAuth, (req: AuthRequest, res) => {
  try {
    const existing = db.prepare('SELECT * FROM resumes WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing || existing.user_id !== req.user!.id) {
      return res.status(404).json({ error: 'Resume not found.' });
    }

    const planCfg = getPlanConfig(req.user!.plan);
    const body = req.body || {};
    const templateId = String(body.templateId || existing.template_id);
    const tpl = RESUME_TEMPLATES.find((t) => t.id === templateId);
    if (tpl && tpl.tier !== 'free' && !planCfg.limits.allTemplates) {
      return res.status(403).json({
        error: `Template "${tpl.name}" requires Pro or Premium.`,
      });
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE resumes
      SET title = ?,
          target_role = ?,
          template_id = ?,
          personal_json = ?,
          sections_json = ?,
          design_json = ?,
          updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      String(body.title ?? existing.title),
      String(body.targetRole ?? existing.target_role),
      templateId,
      JSON.stringify(body.personal ?? JSON.parse(String(existing.personal_json))),
      JSON.stringify(body.sections ?? JSON.parse(String(existing.sections_json))),
      JSON.stringify(body.design ?? JSON.parse(String(existing.design_json))),
      now,
      req.params.id,
      req.user!.id
    );

    const updated = db.prepare('SELECT * FROM resumes WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json(resumeRowToRecord(updated));
  } catch (err) {
    logError('/api/resumes PUT', err, req.user?.id);
    res.status(500).json({ error: 'Failed to save resume.' });
  }
});

app.delete('/api/resumes/:id', requireAuth, (req: AuthRequest, res) => {
  const result = db.prepare('DELETE FROM resumes WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Resume not found.' });
  }
  res.json({ ok: true });
});

app.post('/api/resumes/:id/duplicate', requireAuth, (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    const currentCount = (
      db.prepare('SELECT COUNT(*) as c FROM resumes WHERE user_id = ?').get(req.user!.id) as { c: number }
    ).c;
    if (currentCount >= planCfg.limits.maxResumes) {
      return res.status(403).json({
        error: `Resume limit (${planCfg.limits.maxResumes}) reached for your ${planCfg.name} plan.`,
      });
    }

    const existing = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Resume not found.' });
    }

    const now = new Date().toISOString();
    const newId = `res-${crypto.randomUUID()}`;
    const nextVersion = Number(existing.version_number || 1) + 1;
    const newTitle = String(req.body?.title || `${existing.title} (v${nextVersion})`);

    db.prepare(`
      INSERT INTO resumes (id, user_id, title, target_role, template_id, share_token, is_shared, personal_json, sections_json, design_json, version_number, parent_resume_id, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId,
      req.user!.id,
      newTitle,
      String(req.body?.targetRole || existing.target_role || ''),
      String(existing.template_id),
      String(existing.personal_json),
      String(existing.sections_json),
      String(existing.design_json),
      nextVersion,
      String(existing.parent_resume_id || existing.id),
      now,
      now
    );

    const created = db.prepare('SELECT * FROM resumes WHERE id = ?').get(newId) as Record<string, unknown>;
    res.status(201).json(resumeRowToRecord(created));
  } catch (err) {
    logError('/api/resumes/:id/duplicate', err, req.user?.id);
    res.status(500).json({ error: 'Failed to duplicate resume.' });
  }
});

app.post('/api/resumes/:id/share', requireAuth, (req: AuthRequest, res) => {
  const existing = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Resume not found.' });
  }
  const enable = req.body?.enable !== false;
  const token: string | null = enable
    ? String(existing.share_token || crypto.randomBytes(12).toString('hex'))
    : existing.share_token
    ? String(existing.share_token)
    : null;
  db.prepare('UPDATE resumes SET is_shared = ?, share_token = ?, updated_at = ? WHERE id = ?').run(
    enable ? 1 : 0,
    token,
    new Date().toISOString(),
    String(req.params.id)
  );
  res.json({ isShared: enable, shareToken: enable ? token : null });
});

app.get('/api/public/resumes/:shareToken', (req, res) => {
  const row = db
    .prepare('SELECT * FROM resumes WHERE share_token = ? AND is_shared = 1')
    .get(req.params.shareToken) as Record<string, unknown> | undefined;
  if (!row) {
    return res.status(404).json({ error: 'Shared resume link is invalid or disabled.' });
  }
  res.json(resumeRowToRecord(row));
});

app.get('/api/resumes/:id/export/docx', requireAuth, async (req: AuthRequest, res) => {
  try {
    const row = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Resume not found.' });
    }
    const record = resumeRowToRecord(row);
    const buffer = await generateResumeDocx(record);
    const safeName = (record.title || 'resume').replace(/[^a-zA-Z0-9_-]+/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
    res.send(buffer);
  } catch (err) {
    logError('/api/resumes/:id/export/docx', err, req.user?.id);
    res.status(500).json({ error: 'Failed to generate DOCX export.' });
  }
});

// ATS Score Checker
app.get('/api/ats/reports', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM ats_reports WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      resumeId: r.resume_id,
      fileName: r.file_name,
      overallScore: r.overall_score,
      categoryScores: JSON.parse(String(r.category_scores_json)),
      strengths: JSON.parse(String(r.strengths_json)),
      weaknesses: JSON.parse(String(r.weaknesses_json)),
      missingKeywords: JSON.parse(String(r.missing_keywords_json)),
      recommendations: JSON.parse(String(r.recommendations_json)),
      beforeAfter: JSON.parse(String(r.before_after_json)),
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/ats/analyze', requireAuth, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
    const usedCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM ats_reports WHERE user_id = ? AND created_at >= ?')
        .get(req.user!.id, monthStart) as { c: number }
    ).c;

    if (usedCount >= planCfg.limits.maxAtsChecks) {
      return res.status(403).json({
        error: `You have used ${usedCount}/${planCfg.limits.maxAtsChecks} ATS analyses this month on the ${planCfg.name} plan.`,
      });
    }

    const targetRole = String(req.body?.targetRole || '').trim();
    const resumeId = req.body?.resumeId ? String(req.body.resumeId) : null;
    let resumeText = '';
    let fileName = 'Uploaded Resume';

    if (req.file) {
      fileName = req.file.originalname;
      resumeText = await extractResumeText(req.file.buffer, req.file.originalname, req.file.mimetype);
    } else if (resumeId) {
      const row = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        return res.status(404).json({ error: 'Selected resume not found.' });
      }
      const record = resumeRowToRecord(row);
      fileName = record.title;
      resumeText = resumeRecordToPlainText(record);
    } else if (req.body?.rawText) {
      resumeText = String(req.body.rawText).trim();
      fileName = 'Pasted Resume Text';
    } else {
      return res.status(400).json({ error: 'Please upload a PDF/DOCX file or select a saved resume.' });
    }

    if (resumeText.trim().length < 40) {
      return res.status(400).json({
        error: 'Could not extract sufficient selectable text from this document. If it is a scanned image PDF, please upload a text-based PDF/DOCX or select a saved resume.',
      });
    }

    const analysis = await aiAnalyzeATS(req.user!.id, { resumeText, targetRole });
    const id = `ats-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO ats_reports (id, user_id, resume_id, file_name, overall_score, category_scores_json, strengths_json, weaknesses_json, missing_keywords_json, recommendations_json, before_after_json, raw_text, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      resumeId,
      fileName,
      analysis.overallScore,
      JSON.stringify(analysis.categoryScores),
      JSON.stringify(analysis.strengths),
      JSON.stringify(analysis.weaknesses),
      JSON.stringify(analysis.missingKeywords),
      JSON.stringify(analysis.recommendations),
      JSON.stringify(analysis.beforeAfter),
      resumeText.slice(0, 12000),
      now
    );

    res.status(201).json({
      id,
      userId: req.user!.id,
      resumeId,
      fileName,
      ...analysis,
      createdAt: now,
    });
  } catch (err) {
    logError('/api/ats/analyze', err, req.user?.id);
    const msg = err instanceof Error ? err.message : 'ATS analysis failed.';
    res.status(500).json({ error: msg });
  }
});

// AI Resume Builder Assist
app.post('/api/ai/resume-assist', requireAuth, async (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    const { action, targetRole, content, context } = req.body || {};
    if (!action || !content) {
      return res.status(400).json({ error: 'Action and input content are required.' });
    }
    if (!planCfg.limits.aiRewrite && !['fix_grammar', 'generate_summary'].includes(action)) {
      return res.status(403).json({
        error: 'Advanced AI resume rewriting requires Pro or Premium plan.',
      });
    }
    const result = await aiResumeAssist(req.user!.id, { action, targetRole: String(targetRole || ''), content: String(content), context: String(context || '') });
    res.json(result);
  } catch (err) {
    logError('/api/ai/resume-assist', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'AI assist failed.' });
  }
});

// Job Description Matcher
app.get('/api/job-matches', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM job_descriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      resumeId: r.resume_id,
      company: r.company,
      roleTitle: r.role_title,
      descriptionText: r.description_text,
      matchPct: r.match_pct,
      matchingSkills: JSON.parse(String(r.matching_skills_json)),
      missingSkills: JSON.parse(String(r.missing_skills_json)),
      explanation: r.explanation,
      improvements: JSON.parse(String(r.improvements_json)),
      tailoredSummary: r.tailored_summary,
      tailoredBullets: JSON.parse(String(r.tailored_bullets_json)),
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/ai/job-match', requireAuth, async (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    if (!planCfg.limits.jobMatch) {
      return res.status(403).json({ error: 'Job Description Matching requires Pro or Premium plan.' });
    }
    const { resumeId, company, roleTitle, jobDescription } = req.body || {};
    if (!resumeId || !roleTitle || !jobDescription) {
      return res.status(400).json({ error: 'Select a resume and provide the role title and job description.' });
    }
    const row = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Selected resume not found.' });
    }
    const resumeText = resumeRecordToPlainText(resumeRowToRecord(row));
    const result = await aiMatchJobDescription(req.user!.id, {
      resumeText,
      company: String(company || ''),
      roleTitle: String(roleTitle),
      jobDescription: String(jobDescription),
    });

    const id = `jm-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO job_descriptions (id, user_id, resume_id, company, role_title, description_text, match_pct, matching_skills_json, missing_skills_json, explanation, improvements_json, tailored_summary, tailored_bullets_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      resumeId,
      String(company || ''),
      String(roleTitle),
      String(jobDescription),
      result.matchPct,
      JSON.stringify(result.matchingSkills),
      JSON.stringify(result.missingSkills),
      result.explanation,
      JSON.stringify(result.improvements),
      result.tailoredSummary,
      JSON.stringify(result.tailoredBullets),
      now
    );

    res.status(201).json({
      id,
      userId: req.user!.id,
      resumeId,
      company: String(company || ''),
      roleTitle: String(roleTitle),
      descriptionText: String(jobDescription),
      ...result,
      createdAt: now,
    });
  } catch (err) {
    logError('/api/ai/job-match', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Job match analysis failed.' });
  }
});

// Job Readiness Score
app.post('/api/ai/job-readiness', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { targetRole, resumeId } = req.body || {};
    if (!targetRole) {
      return res.status(400).json({ error: 'Target role is required.' });
    }

    let summaryText = '';
    if (resumeId) {
      const rRow = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (rRow) summaryText = resumeRecordToPlainText(resumeRowToRecord(rRow));
    }
    if (!summaryText) {
      const pRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
        | Record<string, unknown>
        | undefined;
      summaryText = pRow
        ? `Headline: ${pRow.headline}\nSummary: ${pRow.summary}\nTechnical Skills: ${pRow.technical_skills_json}\nSoft Skills: ${pRow.soft_skills_json}\nEducation: ${pRow.education_json}\nExperience: ${pRow.experience_json}\nProjects: ${pRow.projects_json}\nCertifications: ${pRow.certifications_json}`
        : `User: ${req.user!.fullName}`;
    }

    const result = await aiJobReadiness(req.user!.id, {
      profileSummary: summaryText,
      targetRole: String(targetRole),
    });

    const id = `sa-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO skill_assessments (id, user_id, target_role, readiness_score, existing_skills_json, missing_skills_json, roadmap_json, growth_paths_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      String(targetRole),
      result.readinessScore,
      JSON.stringify(result.strengths),
      JSON.stringify(result.skillGaps),
      JSON.stringify(result.improvementPlan),
      '[]',
      now
    );

    res.json({ id, targetRole, ...result, createdAt: now });
  } catch (err) {
    logError('/api/ai/job-readiness', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Job readiness evaluation failed.' });
  }
});

// Bilingual AI Career Assistant (English & Tamil)
app.post('/api/ai/career-chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { message, language, history } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message is required.' });
    }
    const pRow = db.prepare('SELECT headline, summary, technical_skills_json FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;
    const userContext = pRow
      ? `Name: ${req.user!.fullName}, Role: ${pRow.headline}, Skills: ${pRow.technical_skills_json}, Summary: ${pRow.summary}`
      : `Name: ${req.user!.fullName}`;

    const result = await aiCareerChat(req.user!.id, {
      message,
      language: language === 'ta' ? 'ta' : 'en',
      history: Array.isArray(history) ? history : [],
      userContext,
    });
    res.json(result);
  } catch (err) {
    logError('/api/ai/career-chat', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Career assistant unavailable.' });
  }
});

// Project-to-Resume AI
app.post('/api/ai/project-to-resume', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { projectName, description, technologies, role, outcomes } = req.body || {};
    if (!projectName || !description) {
      return res.status(400).json({ error: 'Project name and description are required.' });
    }
    const result = await aiProjectToResume(req.user!.id, {
      projectName: String(projectName),
      description: String(description),
      technologies: String(technologies || ''),
      role: String(role || ''),
      outcomes: String(outcomes || ''),
    });
    res.json(result);
  } catch (err) {
    logError('/api/ai/project-to-resume', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Project conversion failed.' });
  }
});

// Resume Truth Checker
app.post('/api/ai/truth-checker', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { resumeId, rawText } = req.body || {};
    let resumeText = String(rawText || '');
    if (resumeId) {
      const row = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (!row) return res.status(404).json({ error: 'Resume not found.' });
      resumeText = resumeRecordToPlainText(resumeRowToRecord(row));
    }
    if (resumeText.trim().length < 30) {
      return res.status(400).json({ error: 'Select a resume or paste resume content to audit.' });
    }
    const result = await aiTruthChecker(req.user!.id, { resumeText });
    res.json(result);
  } catch (err) {
    logError('/api/ai/truth-checker', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Truth check failed.' });
  }
});

// Skill Gap Analyzer
app.post('/api/ai/skill-gap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    if (!planCfg.limits.skillGap) {
      return res.status(403).json({ error: 'Skill Gap Analyzer is included in the Premium plan.' });
    }
    const { targetRole, currentSkills, experienceSummary } = req.body || {};
    if (!targetRole) {
      return res.status(400).json({ error: 'Target role is required.' });
    }
    let skillsList: string[] = Array.isArray(currentSkills) ? currentSkills : [];
    if (skillsList.length === 0) {
      const pRow = db.prepare('SELECT technical_skills_json, soft_skills_json FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (pRow) {
        skillsList = [
          ...JSON.parse(String(pRow.technical_skills_json || '[]')),
          ...JSON.parse(String(pRow.soft_skills_json || '[]')),
        ];
      }
    }
    const result = await aiSkillGap(req.user!.id, {
      targetRole: String(targetRole),
      currentSkills: skillsList,
      experienceSummary: String(experienceSummary || ''),
    });
    res.json(result);
  } catch (err) {
    logError('/api/ai/skill-gap', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Skill gap analysis failed.' });
  }
});

// Career Growth Predictor
app.post('/api/ai/career-growth', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { interests, resumeId } = req.body || {};
    let profileSummary = '';
    if (resumeId) {
      const rRow = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (rRow) profileSummary = resumeRecordToPlainText(resumeRowToRecord(rRow));
    }
    if (!profileSummary) {
      const pRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
        | Record<string, unknown>
        | undefined;
      profileSummary = pRow
        ? `Headline: ${pRow.headline}\nSummary: ${pRow.summary}\nSkills: ${pRow.technical_skills_json}\nEducation: ${pRow.education_json}\nExperience: ${pRow.experience_json}\nProjects: ${pRow.projects_json}`
        : `User: ${req.user!.fullName}`;
    }
    const result = await aiCareerGrowth(req.user!.id, {
      profileSummary,
      interests: String(interests || 'Technical leadership and career progression'),
    });
    res.json(result);
  } catch (err) {
    logError('/api/ai/career-growth', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Career growth prediction failed.' });
  }
});

// AI Mock Interview
app.get('/api/mock-interviews', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM mock_interviews WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      interviewType: r.interview_type,
      targetRole: r.target_role,
      questions: JSON.parse(String(r.questions_json)),
      evaluations: JSON.parse(String(r.evaluations_json)),
      overallScore: r.overall_score,
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/ai/mock-interview/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const planCfg = getPlanConfig(req.user!.plan);
    if (!planCfg.limits.mockInterview) {
      return res.status(403).json({ error: 'AI Mock Interviews are included in the Premium plan.' });
    }
    const { interviewType, targetRole, resumeId } = req.body || {};
    if (!interviewType || !targetRole) {
      return res.status(400).json({ error: 'Interview type and target role are required.' });
    }
    let resumeContext = '';
    if (resumeId) {
      const rRow = db.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?').get(resumeId, req.user!.id) as
        | Record<string, unknown>
        | undefined;
      if (rRow) resumeContext = resumeRecordToPlainText(resumeRowToRecord(rRow));
    }
    if (!resumeContext) {
      const pRow = db.prepare('SELECT headline, summary, experience_json, projects_json, technical_skills_json FROM user_profiles WHERE user_id = ?').get(req.user!.id) as
        | Record<string, unknown>
        | undefined;
      resumeContext = pRow ? JSON.stringify(pRow) : targetRole;
    }

    const generated = await aiStartMockInterview(req.user!.id, {
      interviewType,
      targetRole: String(targetRole),
      resumeContext,
    });

    const id = `mi-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO mock_interviews (id, user_id, interview_type, target_role, questions_json, evaluations_json, overall_score, created_at)
      VALUES (?, ?, ?, ?, ?, '[]', 0, ?)
    `).run(id, req.user!.id, interviewType, String(targetRole), JSON.stringify(generated.questions), now);

    res.status(201).json({
      id,
      userId: req.user!.id,
      interviewType,
      targetRole,
      questions: generated.questions,
      evaluations: [],
      overallScore: 0,
      createdAt: now,
    });
  } catch (err) {
    logError('/api/ai/mock-interview/start', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to start mock interview.' });
  }
});

app.post('/api/ai/mock-interview/:id/answer', requireAuth, async (req: AuthRequest, res) => {
  try {
    const row = db.prepare('SELECT * FROM mock_interviews WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }
    const { questionId, question, answer } = req.body || {};
    if (!question || !answer) {
      return res.status(400).json({ error: 'Question and answer are required.' });
    }

    const evalResult = await aiEvaluateMockInterview(req.user!.id, {
      interviewType: String(row.interview_type),
      targetRole: String(row.target_role),
      question: String(question),
      answer: String(answer),
    });

    const existingEvals = JSON.parse(String(row.evaluations_json || '[]')) as Array<Record<string, unknown>>;
    const filtered = existingEvals.filter((e) => e.questionId !== questionId);
    filtered.push({
      questionId,
      question,
      answer,
      ...evalResult,
    });

    const avg = Math.round(
      filtered.reduce((sum, e) => {
        const s =
          (Number(e.relevance || 0) + Number(e.clarity || 0) + Number(e.completeness || 0) + Number(e.communication || 0)) /
          4;
        return sum + s;
      }, 0) / filtered.length
    );

    db.prepare('UPDATE mock_interviews SET evaluations_json = ?, overall_score = ? WHERE id = ?').run(
      JSON.stringify(filtered),
      avg,
      req.params.id
    );

    res.json({
      evaluation: { questionId, question, answer, ...evalResult },
      evaluations: filtered,
      overallScore: avg,
    });
  } catch (err) {
    logError('/api/ai/mock-interview/:id/answer', err, req.user?.id);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to evaluate answer.' });
  }
});

// Job Application Tracker
app.get('/api/applications', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM job_applications WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      companyName: r.company_name,
      jobTitle: r.job_title,
      jobDescription: r.job_description,
      applicationDate: r.application_date,
      resumeId: r.resume_id,
      resumeTitle: r.resume_title,
      status: r.status,
      interviewDate: r.interview_date,
      notes: r.notes,
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/applications', requireAuth, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    if (!b.companyName || !b.jobTitle) {
      return res.status(400).json({ error: 'Company name and job title are required.' });
    }
    const id = `app-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    let resumeTitle = String(b.resumeTitle || '');
    if (b.resumeId && !resumeTitle) {
      const rRow = db.prepare('SELECT title FROM resumes WHERE id = ? AND user_id = ?').get(b.resumeId, req.user!.id) as
        | { title: string }
        | undefined;
      if (rRow) resumeTitle = rRow.title;
    }

    db.prepare(`
      INSERT INTO job_applications (id, user_id, company_name, job_title, job_description, application_date, resume_id, resume_title, status, interview_date, notes, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      String(b.companyName),
      String(b.jobTitle),
      String(b.jobDescription || ''),
      String(b.applicationDate || now.slice(0, 10)),
      b.resumeId ? String(b.resumeId) : null,
      resumeTitle,
      String(b.status || 'Applied'),
      String(b.interviewDate || ''),
      String(b.notes || ''),
      now,
      now
    );

    if (b.interviewDate) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at)
        VALUES (?, ?, ?, ?, 'reminder', 0, ?)
      `).run(
        `notif-${crypto.randomUUID()}`,
        req.user!.id,
        `Interview Scheduled: ${b.companyName}`,
        `${b.jobTitle} interview set for ${b.interviewDate}.`,
        now
      );
    }

    const row = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      id: row.id,
      userId: row.user_id,
      companyName: row.company_name,
      jobTitle: row.job_title,
      jobDescription: row.job_description,
      applicationDate: row.application_date,
      resumeId: row.resume_id,
      resumeTitle: row.resume_title,
      status: row.status,
      interviewDate: row.interview_date,
      notes: row.notes,
      updatedAt: row.updated_at,
      createdAt: row.created_at,
    });
  } catch (err) {
    logError('/api/applications POST', err, req.user?.id);
    res.status(500).json({ error: 'Failed to create application.' });
  }
});

app.put('/api/applications/:id', requireAuth, (req: AuthRequest, res) => {
  const existing = db.prepare('SELECT * FROM job_applications WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Application not found.' });
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE job_applications
    SET company_name = ?, job_title = ?, job_description = ?, application_date = ?, resume_id = ?, resume_title = ?, status = ?, interview_date = ?, notes = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    String(b.companyName ?? existing.company_name),
    String(b.jobTitle ?? existing.job_title),
    String(b.jobDescription ?? existing.job_description),
    String(b.applicationDate ?? existing.application_date),
    b.resumeId !== undefined ? b.resumeId : existing.resume_id,
    String(b.resumeTitle ?? existing.resume_title),
    String(b.status ?? existing.status),
    String(b.interviewDate ?? existing.interview_date),
    String(b.notes ?? existing.notes),
    now,
    req.params.id,
    req.user!.id
  );
  const updated = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json({
    id: updated.id,
    userId: updated.user_id,
    companyName: updated.company_name,
    jobTitle: updated.job_title,
    jobDescription: updated.job_description,
    applicationDate: updated.application_date,
    resumeId: updated.resume_id,
    resumeTitle: updated.resume_title,
    status: updated.status,
    interviewDate: updated.interview_date,
    notes: updated.notes,
    updatedAt: updated.updated_at,
    createdAt: updated.created_at,
  });
});

app.delete('/api/applications/:id', requireAuth, (req: AuthRequest, res) => {
  const result = db.prepare('DELETE FROM job_applications WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Application not found.' });
  res.json({ ok: true });
});

// Notifications & Feedback & Subscriptions
app.post('/api/notifications/:id/read', requireAuth, (req: AuthRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

app.post('/api/feedback', requireAuth, (req: AuthRequest, res) => {
  const { category, message, rating } = req.body || {};
  if (!message || String(message).trim().length < 5) {
    return res.status(400).json({ error: 'Please include feedback details.' });
  }
  const id = `fb-${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO feedback (id, user_id, user_email, category, message, rating, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)
  `).run(id, req.user!.id, req.user!.email, String(category || 'General'), String(message).trim(), Number(rating || 5), new Date().toISOString());
  res.status(201).json({ ok: true, id });
});

app.post('/api/subscriptions/checkout', requireAuth, (req: AuthRequest, res) => {
  try {
    const { plan, billingCycle } = req.body || {};
    if (!['free', 'pro', 'premium'].includes(plan)) {
      return res.status(400).json({ error: 'Invalid plan selected.' });
    }
    const planCfg = getPlanConfig(plan);
    const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
    const price = cycle === 'annual' ? planCfg.priceAnnual : planCfg.priceMonthly;
    const now = new Date().toISOString();

    db.prepare('UPDATE users SET plan = ?, updated_at = ? WHERE id = ?').run(plan, now, req.user!.id);
    db.prepare(`
      INSERT INTO subscriptions (id, user_id, plan, billing_cycle, status, price_usd, started_at, updated_at)
      VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(`sub-${crypto.randomUUID()}`, req.user!.id, plan, cycle, price, now, now);

    db.prepare(`
      INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at)
      VALUES (?, ?, ?, ?, 'success', 0, ?)
    `).run(
      `notif-${crypto.randomUUID()}`,
      req.user!.id,
      `${planCfg.name} Plan Active`,
      `Your ${planCfg.name} (${cycle}) subscription is now active.`,
      now
    );

    res.json({ ok: true, plan, billingCycle: cycle, priceUsd: price });
  } catch (err) {
    logError('/api/subscriptions/checkout', err, req.user?.id);
    res.status(500).json({ error: 'Failed to update subscription.' });
  }
});

// Admin-only Dashboard API
app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const users = db
    .prepare('SELECT id, full_name, email, phone, role, email_verified, plan, created_at FROM users ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  const resumesCount = (db.prepare('SELECT COUNT(*) as c FROM resumes').get() as { c: number }).c;
  const atsCount = (db.prepare('SELECT COUNT(*) as c FROM ats_reports').get() as { c: number }).c;
  const interviewsCount = (db.prepare('SELECT COUNT(*) as c FROM mock_interviews').get() as { c: number }).c;
  const aiUsage = db
    .prepare('SELECT feature, COUNT(*) as count FROM ai_usage_logs GROUP BY feature ORDER BY count DESC LIMIT 12')
    .all();
  const errorLogs = db.prepare('SELECT * FROM error_logs ORDER BY created_at DESC LIMIT 25').all();
  const feedbackList = db.prepare('SELECT * FROM feedback ORDER BY created_at DESC LIMIT 30').all();
  const subscriptions = db.prepare('SELECT * FROM subscriptions ORDER BY updated_at DESC LIMIT 30').all();

  res.json({
    stats: {
      totalUsers: users.length,
      resumesGenerated: resumesCount,
      atsAnalyses: atsCount,
      mockInterviews: interviewsCount,
      paidUsers: users.filter((u) => u.plan !== 'free').length,
    },
    users: users.map((u) => ({
      id: u.id,
      fullName: u.full_name,
      email: u.email,
      role: u.role,
      emailVerified: Boolean(u.email_verified),
      plan: u.plan,
      createdAt: u.created_at,
    })),
    aiUsage,
    errorLogs,
    feedbackList,
    subscriptions,
  });
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const { role, plan } = req.body || {};
  db.prepare(`
    UPDATE users
    SET role = COALESCE(?, role),
        plan = COALESCE(?, plan),
        updated_at = ?
    WHERE id = ?
  `).run(
    role === 'admin' || role === 'user' ? role : null,
    ['free', 'pro', 'premium'].includes(plan) ? plan : null,
    new Date().toISOString(),
    req.params.id
  );
  res.json({ ok: true });
});

app.put('/api/admin/pricing/:id', requireAuth, requireAdmin, (req, res) => {
  const { priceMonthly, priceAnnual, description, features } = req.body || {};
  db.prepare(`
    UPDATE pricing_plans
    SET price_monthly = COALESCE(?, price_monthly),
        price_annual = COALESCE(?, price_annual),
        description = COALESCE(?, description),
        features_json = COALESCE(?, features_json),
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof priceMonthly === 'number' ? priceMonthly : null,
    typeof priceAnnual === 'number' ? priceAnnual : null,
    typeof description === 'string' ? description : null,
    Array.isArray(features) ? JSON.stringify(features) : null,
    new Date().toISOString(),
    req.params.id
  );
  res.json({ ok: true });
});

app.patch('/api/admin/feedback/:id', requireAuth, requireAdmin, (req, res) => {
  const { status } = req.body || {};
  if (!['Open', 'Reviewed', 'Resolved'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE feedback SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});

// Start Vite middleware or static production serving
const PORT = Number(process.env.PORT||3000);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ResuVexa AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
