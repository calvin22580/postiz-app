'use client';
// OURS (2026-12-21): upstream's post generator button on the Calendar. Its
// route (`POST /posts/generator`) calls OpenAI, so OpenAiHelpersGuard refuses
// it with 503 without OPENAI_API_KEY; the button is left out then, like the
// other helpers in ai.helper.tsx. launches.component.tsx imports this in place
// of upstream's component; with a key set it is upstream's component unchanged.
import { FC } from 'react';
import { GeneratorComponent } from '@gitroom/frontend/components/launches/generator/generator';
import { OursIfAiHelper } from '@gitroom/frontend/ours/ai/ai.helper';

export const OursGeneratorComponent: FC = () => (
  <OursIfAiHelper>
    <GeneratorComponent />
  </OursIfAiHelper>
);
