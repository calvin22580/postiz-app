'use client';
// OURS: the last onboarding step. Upstream's is a tutorial video from
// Postiz's own YouTube channel, which shows customers another product's
// name; this says what happens next in our service instead. Rendered by one
// marked line in components/onboarding/onboarding.modal.tsx.
import { FC } from 'react';
import { useRouter } from 'next/navigation';
import { brand } from '@gitroom/frontend/ours/brand/brand';

// the step's name in the onboarding progress bar
export const NEXT_STEPS_LABEL = 'What happens next';

const STEPS = [
  {
    title: 'Tell us about your business',
    text: 'Add your website and we build your business profile from it, or type in your details if you don’t have one. You check it and fix anything that isn’t right.',
  },
  {
    title: 'We write your week',
    // one detail gives one idea per platform, so never promise a full week
    text: 'Posts for the week ahead, written only from what your profile says. The more it says, the more we can write.',
  },
  {
    title: 'You approve',
    text: 'Nothing goes out until you say yes. Approve, change or reject each post.',
  },
];

export const OursOnboardingNextSteps: FC<{ onBack: () => void; onFinish: () => void }> = ({
  onBack,
  onFinish,
}) => {
  const router = useRouter();
  const start = () => {
    onFinish();
    router.push('/business-profile');
  };

  return (
    <div className="flex flex-col gap-[24px] flex-1" data-testid="onboarding-next-steps">
      <div className="flex gap-[4px] flex-col text-center">
        <h2 className="text-[24px] font-semibold">How {brand.name} works</h2>
        <p className="text-[14px] text-textItemBlur">Three steps to your first week of posts.</p>
      </div>
      <ol className="flex flex-col gap-[12px] max-w-[520px] w-full mx-auto">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-[14px] rounded-[16px] bg-newBgColor p-[16px]">
            <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-btnPrimary text-[14px] font-[600] text-white">
              {index + 1}
            </span>
            <span className="flex flex-col gap-[2px]">
              <span className="text-[16px] font-[600]">{step.title}</span>
              <span className="text-[14px] leading-[1.5] text-textItemBlur">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex justify-between gap-[12px] pt-[24px] mt-auto flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="h-[44px] px-[20px] rounded-full border-[2px] border-newBorder text-[15px] font-[600] hover:bg-newBgColor"
        >
          Back
        </button>
        <button
          type="button"
          onClick={start}
          className="h-[44px] px-[24px] rounded-full bg-btnPrimary text-white text-[15px] font-[600]"
        >
          Set up your profile
        </button>
      </div>
    </div>
  );
};
