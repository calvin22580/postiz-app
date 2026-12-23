// OURS (2026-12-23): what signing in says, and does, while something of ours
// (the database, say) is away.
import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';

export const LOGIN_UNAVAILABLE =
  'Sign-in is not available right now. Please try again in a few minutes.';

// Upstream and our own code refuse a visitor with `new Error('…')` or an
// HttpException, and those words are shown as they are. For anything else (a
// database, network or type error) the visitor gets one plain sentence.
export const signInRefusal = (err: unknown) =>
  err instanceof HttpException ||
  (err instanceof Error && err.constructor === Error && !('code' in err))
    ? err.message
    : LOGIN_UNAVAILABLE;

// The database could not answer, so nobody knows whether the session is valid.
// The request is refused, but the browser keeps its session and can ask again.
// No body, like the signed-out answer, so no screen takes it for data.
export const refuseWhileAway = (err: unknown, res: Response) => {
  const away =
    err instanceof Prisma.PrismaClientKnownRequestError ||
    err instanceof Prisma.PrismaClientUnknownRequestError ||
    err instanceof Prisma.PrismaClientInitializationError ||
    err instanceof Prisma.PrismaClientRustPanicError;
  if (away) res.status(503).send();
  return away;
};
