// OURS (2026-12-27): the answer to a right password while the code is still to
// come. Every client gets the ticket in the body and no session (login.tsx,
// the phone apps).
import { HttpException } from '@nestjs/common';
import type { Response } from 'express';

export class TwoStepNeeded extends HttpException {
  constructor(ticket: string, offAt: Date | null) {
    super({ twoStep: true, ticket, offAt, message: 'Enter the code from your authenticator app.' }, 403);
  }
}

// For the sign-in route, which answers its own errors (auth.controller.ts).
export const asksSecondStep = (err: unknown, response: Response) => {
  if (!(err instanceof TwoStepNeeded)) return false;
  response.status(err.getStatus()).json(err.getResponse());
  return true;
};
