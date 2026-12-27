'use client';
// OURS (2026-12-27): the "Saved words" button in the post editor. It takes the
// place of upstream's signature button and holds the signatures too, so there
// is one place to look. While ideas are off it is upstream's button, untouched.
import { FC, ReactNode, useState } from 'react';
import { SignatureBox as UpstreamSignatureBox } from '@gitroom/frontend/components/signature';
import { SignaturesComponent } from '@gitroom/frontend/components/settings/signatures.component';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { Notice } from '@gitroom/frontend/ours/plans/plan.ui';
import { useSavedWords, useSignatures, WordsKind } from '@gitroom/frontend/ours/ideas/ideas.hooks';
import { quiet, SavedWordsForm, WordsPreview } from '@gitroom/frontend/ours/ideas/saved.words.ui';

// The words go in as text, a paragraph for each line, after a blank line at the
// end of the post. Never as HTML: they are whatever the owner typed.
export const insertWords = (editor: any, text: string) => {
  if (!editor) return;
  const lines = text.split('\n').map((line) => ({
    type: 'paragraph',
    ...(line ? { content: [{ type: 'text', text: line }] } : {}),
  }));
  const { doc } = editor.state;
  if (editor.isEmpty) {
    editor.chain().setContent(lines, true).focus('end').run();
    return;
  }
  const last = doc.lastChild;
  const blankLast = last?.type.name === 'paragraph' && !last.content.size;
  editor
    .chain()
    .insertContentAt(doc.content.size, blankLast ? lines : [{ type: 'paragraph' }, ...lines])
    .focus('end')
    .run();
};

const Section: FC<{ title: string; empty: string; action: string; onAction: () => void; children: ReactNode[] }> = ({
  title,
  empty,
  action,
  onAction,
  children,
}) => (
  <section aria-label={title} className="flex flex-col gap-[8px]">
    <div className="flex items-center justify-between gap-[12px]">
      <h3 className="text-[16px] font-[600]">{title}</h3>
      <button type="button" className={quiet} onClick={onAction}>{action}</button>
    </div>
    {children.length ? children : <p className="text-[14px] leading-[1.6] text-textItemBlur">{empty}</p>}
  </section>
);

const Pick: FC<{ name?: string; text: string; onPick: (text: string) => void }> = ({ name, text, onPick }) => (
  <button
    type="button"
    onClick={() => onPick(text)}
    className="w-full rounded-[10px] border border-newBorder bg-newBgColor px-[14px] py-[10px] text-start outline-none hover:border-btnPrimary focus-visible:ring-2 focus-visible:ring-btnPrimary"
  >
    <WordsPreview name={name} text={text} short />
  </button>
);

export const SavedWordsPicker: FC<{ editor: any; close: () => void }> = ({ editor, close }) => {
  const modal = useModals();
  const { data, error, mutate } = useSavedWords(useUser()?.orgId);
  const { data: signatures } = useSignatures();
  const [adding, setAdding] = useState<WordsKind | null>(null);
  const words = data?.on ? data.words : [];

  const pick = (text: string) => {
    insertWords(editor, text);
    close();
  };

  if (adding) {
    return (
      <SavedWordsForm
        key={adding}
        kind={adding}
        initialText={adding === 'CAPTION' ? editor?.getText({ blockSeparator: '\n' }).trim() : ''}
        onSaved={async () => {
          await mutate();
          setAdding(null);
        }}
        onCancel={() => setAdding(null)}
      />
    );
  }

  const list = (kind: WordsKind) =>
    words
      .filter((saved) => saved.kind === kind)
      .map((saved) => <Pick key={saved.id} name={saved.name} text={saved.text} onPick={pick} />);

  return (
    <div className="flex w-[600px] max-w-full flex-col gap-[24px] mobile:w-full" data-testid="saved-words-picker">
      <p className="text-[14px] leading-[1.6] text-textItemBlur">Choose one to add it to the end of your post.</p>
      {error ? (
        <Notice tone="attention">
          We couldn’t load your saved words.{' '}
          <button type="button" className="underline underline-offset-4" onClick={() => mutate()}>Try again</button>
        </Notice>
      ) : !data ? (
        <div className="h-[120px] animate-pulse rounded-[10px] bg-newBgLineColor" aria-busy="true" />
      ) : (
        <>
          <Section
            title="Captions"
            empty="Save words you use often, such as your opening hours or how to book."
            action="New caption"
            onAction={() => setAdding('CAPTION')}
          >
            {list('CAPTION')}
          </Section>
          <Section
            title="Hashtags"
            empty="Save a group of hashtags to add them all in one go."
            action="New hashtag group"
            onAction={() => setAdding('HASHTAGS')}
          >
            {list('HASHTAGS')}
          </Section>
        </>
      )}
      <Section
        title="Signatures"
        empty="A signature can be added to every new post for you."
        action="Add or change signatures"
        onAction={() =>
          modal.openModal({ title: 'Signatures', withCloseButton: true, children: <SignaturesComponent /> })
        }
      >
        {(Array.isArray(signatures) ? signatures : []).map((signature) => (
          <Pick key={signature.id} text={signature.content} onPick={pick} />
        ))}
      </Section>
    </div>
  );
};

export const SignatureBox: FC<{ editor: any }> = ({ editor }) => {
  const modals = useModals();
  const { data: features } = usePlanFeatures(useUser()?.orgId);
  if (!features?.ideas) return <UpstreamSignatureBox editor={editor} />;
  return (
    <button
      type="button"
      onClick={() =>
        modals.openModal({
          title: 'Saved words',
          withCloseButton: true,
          children: (close) => <SavedWordsPicker editor={editor} close={close} />,
        })
      }
      aria-label="Saved words"
      data-tooltip-id="tooltip"
      data-tooltip-content="Saved captions, hashtags and signatures"
      className="select-none cursor-pointer rounded-[6px] mobile:rounded-[8px] w-[30px] h-[30px] mobile:w-[40px] mobile:h-[40px] bg-newColColor mobile:bg-newSettings flex justify-center items-center"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        className="mobile:w-[20px] mobile:h-[20px]"
        viewBox="0 0 24 24"
        fill="none"
      >
        <path
          d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4.5L6 21V4ZM9.5 7.5h5M9.5 11h5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
};
