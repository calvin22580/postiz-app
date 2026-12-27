'use client';
// OURS: "Turn your photos into posts", the button everything starts from. The
// large one opens its own page; the slim one sits above the calendar, which is
// where the app opens, and hands the photos over to that page.
import { ChangeEvent, DragEvent, FC, ReactNode, useRef, useState } from 'react';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { handOverPhotos, usePhotoPosts } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';

// named one by one, so an iPhone hands its photos over as JPEGs
const ACCEPT = 'image/jpeg,image/png,image/webp';

export const primary = clsx(
  'flex min-h-[48px] items-center justify-center rounded-[10px] bg-btnPrimary px-[24px] py-[10px] text-[16px] font-[600] text-white disabled:opacity-60',
  focusRing
);

export const ChoosePhotos: FC<{ onChosen: (files: File[]) => void; className?: string; children: ReactNode; testId?: string }> = ({
  onChosen,
  className = primary,
  children,
  testId = 'photo-posts-choose',
}) => {
  const input = useRef<HTMLInputElement>(null);
  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) onChosen(files);
  };
  return (
    <>
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" aria-hidden="true" tabIndex={-1} data-testid={`${testId}-input`} onChange={chosen} />
      <button type="button" className={className} data-testid={testId} onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  );
};

// Photos dragged from a computer's folder land anywhere inside.
export const DropPhotos: FC<{ onChosen: (files: File[]) => void; className?: string; children: ReactNode; testId?: string }> = ({
  onChosen,
  className,
  children,
  testId,
}) => {
  const [over, setOver] = useState(false);
  const holdsFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
  return (
    <section
      data-testid={testId}
      className={clsx(className, over && 'ring-2 ring-btnPrimary ring-offset-2 ring-offset-newBgColorInner')}
      onDragOver={(e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onChosen(files);
      }}
    >
      {children}
    </section>
  );
};

const YELLOW = 'rounded-[20px] bg-[#FFE15A] text-[#121212]';

export const StartCard: FC<{ onChosen: (files: File[]) => void }> = ({ onChosen }) => (
  <DropPhotos onChosen={onChosen} testId="photo-posts-start" className={clsx(YELLOW, 'flex flex-col gap-[8px] p-[28px] mobile:p-[20px]')}>
    <h1 className="k-display text-[30px] leading-[1.15] mobile:text-[24px]">Turn your photos into posts</h1>
    <p className="text-[16px] leading-[1.5]">We write them and schedule them for you.</p>
    <div className="mt-[12px] flex flex-wrap items-center gap-[14px]">
      <ChoosePhotos onChosen={onChosen} className={clsx(primary, 'mobile:w-full')}>
        Choose photos
      </ChoosePhotos>
      <span className="text-[14px] mobile:hidden">or drop them here</span>
    </div>
  </DropPhotos>
);

// Above the calendar, called from upstream's launches.component.tsx by one
// marked line. Nothing while it is switched off, or before a channel that can
// take these posts is connected.
export const PhotoPostsBar: FC = () => {
  const { data } = usePhotoPosts();
  const router = useRouter();
  if (!data?.on || !data.channels.some((c) => !c.why)) return null;
  const go = (files: File[]) => {
    handOverPhotos(files);
    router.push('/photo-posts');
  };
  return (
    <DropPhotos onChosen={go} testId="photo-posts-bar" className={clsx(YELLOW, 'flex flex-wrap items-center gap-x-[16px] gap-y-[10px] px-[18px] py-[12px]')}>
      <div className="min-w-0 flex-1 basis-[200px]">
        <h2 className="text-[16px] font-[600] leading-[1.35]">Turn your photos into posts</h2>
        <p className="text-[14px] leading-[1.45]">We write them and schedule them for you.</p>
      </div>
      <ChoosePhotos onChosen={go} className={clsx(primary, '!min-h-[42px] !text-[14px] mobile:w-full')}>
        Choose photos
      </ChoosePhotos>
    </DropPhotos>
  );
};
