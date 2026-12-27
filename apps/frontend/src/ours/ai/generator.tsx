'use client';
// OURS (2026-12-21): upstream's post generator button on the Calendar. Its
// route (`POST /posts/generator`) calls OpenAI, so OpenAiHelpersGuard refuses
// it with 503 without OPENAI_API_KEY; the button is left out then, like the
// other helpers in ai.helper.tsx. launches.component.tsx imports this in place
// of upstream's component; with a key set it is upstream's component unchanged,
// fetched when it is drawn (2026-12-27, ours/speed).
import { FC } from 'react';
import dynamic from 'next/dynamic';
import { OursIfAiHelper } from '@gitroom/frontend/ours/ai/ai.helper';
import { part } from '@gitroom/frontend/ours/speed/load.later';

const GeneratorComponent = dynamic(
  () => part(() => import('@gitroom/frontend/components/launches/generator/generator'), 'GeneratorComponent', () => null),
  { ssr: false }
);

export const OursGeneratorComponent: FC = () => (
  <OursIfAiHelper>
    <GeneratorComponent />
  </OursIfAiHelper>
);
