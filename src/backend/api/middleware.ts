import type { NextFunction, Request, Response } from 'express';
import {
  resolveBearerToken,
  type AuthenticatedUserContext,
} from '../auth/service.ts';

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUserContext;
  bearerToken?: string;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty Bearer token.' });
    return;
  }

  try {
    const user = await resolveBearerToken(token);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired token.' });
      return;
    }
    req.authUser = user;
    req.bearerToken = token;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(401).json({ error: 'Unauthorized: Token verification failed.' });
  }
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const user = await resolveBearerToken(token);
        if (user) {
          req.authUser = user;
          req.bearerToken = token;
        }
      } catch {
        // Ignore invalid optional tokens
      }
    }
  }
  next();
}
