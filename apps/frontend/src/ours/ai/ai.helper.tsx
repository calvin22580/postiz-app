'use client';
// OURS (2026-12-21): upstream's OpenAI helpers are shown only when the server
// has OPENAI_API_KEY (the layout's `aiHelper`, from
// libraries/nestjs-libraries/src/ours/ai/openai.helpers.ts). Without it they
// cannot answer: the API refuses them with 503 (OpenAiHelpersGuard), so the
// app leaves out the editor's chat assistant, "Generate AI Image", the
// design tool's "AI Img" tab and HeyGen's "Generate Voice", and a new Auto
// Post starts with "Autogenerate content" at No, instead of offering
// something that fails.
import { FC, ReactNode } from 'react';
import { useVariables } from '@gitroom/react/helpers/variable.context';

export const useAiHelper = () => !!useVariables().aiHelper;

export const OursIfAiHelper: FC<{ children: ReactNode }> = ({ children }) =>
  useAiHelper() ? <>{children}</> : null;
