'use client';
// OURS (2026-12-21): upstream's OpenAI helpers are shown only when the server
// has OPENAI_API_KEY (the layout's `aiHelper`, from
// libraries/nestjs-libraries/src/ours/ai/openai.helpers.ts). Without it they
// cannot answer: the API refuses them with 503 (OpenAiHelpersGuard), so the
// app leaves out the editor's chat assistant, "Generate AI Image", the
// design tool's "AI Img" tab and HeyGen's "Generate Voice", and a new Auto
// Post leaves out "Autogenerate content" and "Generate Picture?" and says why,
// instead of offering something that fails.
import { FC, ReactNode } from 'react';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export const useAiHelper = () => !!useVariables().aiHelper;

// `orIf` keeps a choice that is already saved as Yes on screen, so the owner
// can switch it back to No. `fallback` is drawn in its place when it is left
// out.
export const OursIfAiHelper: FC<{
  children: ReactNode;
  orIf?: boolean;
  fallback?: ReactNode;
}> = ({ children, orIf, fallback = null }) =>
  useAiHelper() || orIf ? <>{children}</> : <>{fallback}</>;

export const OursAiHelperOffNote: FC = () => {
  const t = useT();
  return (
    <div className="text-[14px] text-textItemBlur mb-[16px]" data-testid="ours-ai-helper-off">
      {t(
        'ours_autopost_ai_off',
        'Automatic writing and pictures are not available, so each autopost uses the post content you write below.'
      )}
    </div>
  );
};
