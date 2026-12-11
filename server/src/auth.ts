import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db, type InviteRow, type UserRow } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'wishwalk-dev-secret-change-in-production';
const COOKIE_NAME = 'wishwalk_token';

const USER_COLORS = [
  '#2563eb',
  '#d97706',
  '#059669',
  '#dc2626',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#4f46e5',
];

export interface AuthPayload {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  color: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
}

export function verifyToken(token: string | undefined | null): AuthPayload | null {
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET) as AuthPayload;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: '로그인이 필요합니다.' });
    return;
  }
  req.user = payload;
  next();
}

function setAuthCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export const authRouter = Router();

authRouter.post('/register', async (req: Request, res: Response) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.displayName || username).trim();
  const inviteCode = String(req.body?.inviteCode || '').trim();

  if (username.length < 2 || username.length > 32) {
    res.status(400).json({ error: '아이디는 2자 이상 32자 이하로 입력해주세요.' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: '비밀번호는 4자 이상이어야 합니다.' });
    return;
  }
  if (!inviteCode) {
    res.status(400).json({ error: '초대코드를 입력해주세요.' });
    return;
  }

  const invite = db
    .prepare('SELECT * FROM invite_codes WHERE code = ?')
    .get(inviteCode) as InviteRow | undefined;

  if (!invite || invite.used_count >= invite.max_uses) {
    res.status(403).json({ error: '유효하지 않거나 만료된 초대코드입니다.' });
    return;
  }

  const existingUser = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(username) as { id: string } | undefined;

  if (existingUser) {
    res.status(409).json({ error: '이미 사용 중인 아이디입니다.' });
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  const role = countRow.cnt === 0 ? 'admin' : 'member';
  const color = USER_COLORS[countRow.cnt % USER_COLORS.length];
  const id = uuidv4();
  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, username, display_name, password_hash, role, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, username, displayName || username, passwordHash, role, color, now);

  db.prepare('UPDATE invite_codes SET used_count = used_count + 1 WHERE code = ?').run(inviteCode);

  const payload: AuthPayload = {
    userId: id,
    username,
    displayName: displayName || username,
    role,
    color,
  };
  const token = signToken(payload);
  setAuthCookie(res, token);
  res.status(201).json({ user: payload, token });
});

authRouter.post('/login', async (req: Request, res: Response) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  const user = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(username) as UserRow | undefined;

  if (!user) {
    res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    return;
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    return;
  }

  const payload: AuthPayload = {
    userId: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    color: user.color,
  };
  const token = signToken(payload);
  setAuthCookie(res, token);
  res.json({ user: payload, token });
});

authRouter.post('/logout', (_req: Request, res: Response) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const token = extractTokenFromRequest(req);
  res.json({ user: req.user, token });
});

export const invitesRouter = Router();

invitesRouter.get('/', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT code, created_by, max_uses, used_count, created_at FROM invite_codes ORDER BY created_at DESC')
    .all() as unknown as InviteRow[];
  res.json({ invites: rows });
});

invitesRouter.post('/', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const customCode = String(req.body?.code || '').trim();
  const maxUsesRaw = Number(req.body?.maxUses ?? 20);
  const maxUses = Number.isFinite(maxUsesRaw) && maxUsesRaw > 0 ? Math.floor(maxUsesRaw) : 20;
  const code = customCode || `WW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const existing = db.prepare('SELECT code FROM invite_codes WHERE code = ?').get(code);
  if (existing) {
    res.status(409).json({ error: '이미 존재하는 초대코드입니다.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO invite_codes (code, created_by, max_uses, used_count, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(code, req.user?.username || 'member', maxUses, 0, now);

  res.status(201).json({
    invite: {
      code,
      created_by: req.user?.username || 'member',
      max_uses: maxUses,
      used_count: 0,
      created_at: now,
    },
  });
});
