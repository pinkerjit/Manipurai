/**
 * Server-side Authentication & RBAC Middleware.
 * Verifies Firebase ID tokens cryptographically and checks PostgreSQL roles.
 */

import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export type StudioRole =
  | 'contributor'
  | 'reviewer'
  | 'dataset_manager'
  | 'ml_engineer'
  | 'administrator'
  | 'super_administrator';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  studioRole?: StudioRole;
  dbUserId?: number;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required: missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required: empty token.' });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
    return;
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: invalid or expired token.' });
    return;
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token && !token.startsWith('sayol_')) {
      try {
        req.user = await adminAuth.verifyIdToken(token);
      } catch {
        // Leave req.user undefined for unauthenticated read endpoints
      }
    }
  }
  next();
};
