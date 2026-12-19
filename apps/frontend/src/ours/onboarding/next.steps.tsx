'use client';
// OURS (2026-12-16): Guide owners to their own post, including after skipping channel setup.
// OURS: the last onboarding step. Upstream's is a tutorial video from
// Postiz's own YouTube channel, which shows customers another product's
// name; this says what happens next in our service instead. Rendered by one
// marked line in components/onboarding/onboarding.modal.tsx.
import { FC } from 'react';

// the step's name in the onboarding progress bar
export const NEXT_STEPS_LABEL = 'What happens next';

const STEPS = [
  {
    title: 'Connect a channel',
    text: 'Use Add Channel for a supported account you manage. Review permissions first.',
  },
  {
    title: 'Write your own post',
    text: 'Choose Create Post, pick a connected channel and write your post.',
  },
  {
    title: 'Review and schedule',
    text: 'Check the post, account, date and time. Choose Schedule (in the Post menu on phones).',
  },
];

// The parent closes the modal and navigates to /launches once.
export const OursOnboardingNextSteps: FC<{ onBack: () => void; onFinish: () => void }> = ({
  onBack,
  onFinish,
}) => {
  return (
    <div className="flex flex-col gap-[24px] mobile:gap-[16px] w-full max-w-[520px] mx-auto" data-testid="onboarding-next-steps">
      <div className="flex gap-[4px] flex-col text-center">
        <h2 className="text-[24px] mobile:text-[20px] font-semibold">Plan your first post</h2>
        <p className="text-[14px] text-textItemBlur">Explore Calendar now or connect a channel first.</p>
      </div>
      <ol className="flex flex-col gap-[12px]">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-[14px] rounded-[16px] bg-newBgColor p-[16px] mobile:p-[12px] mobile:gap-[10px]">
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
      <div className="flex justify-between gap-[12px] flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="h-[44px] px-[20px] xs:px-[12px] focus-visible:ring-2 focus-visible:ring-btnPrimary rounded-full border-[2px] border-newBorder text-[15px] font-[600] hover:bg-newBgColor"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onFinish}
          className="h-[44px] px-[24px] xs:px-[14px] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-btnPrimary rounded-full bg-btnPrimary text-white text-[15px] font-[600]"
        >
          Open Calendar
        </button>
      </div>
    </div>
  );
};
