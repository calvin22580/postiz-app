'use client';
// OURS (2026-12-27): "Ideas": somewhere to jot down what to post about, and to
// keep the captions and hashtags used again and again. "Make a post" opens the
// usual editor with the idea in it; nothing is posted from here.
import { FC, useId, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useMediaDirectory } from '@gitroom/react/helpers/use.media.directory';
import { VideoFrame } from '@gitroom/react/helpers/video.frame';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { IDEA_MEDIA_MAX, WORDS_MAX } from '@gitroom/nestjs-libraries/ours/ideas/idea.config';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { MediaBox, mediaLibrarySize } from '@gitroom/frontend/components/media/media.component';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { escapeHtml } from '@gitroom/frontend/ours/first-week/first.week.content';
import { Button, Card, Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  Idea,
  IdeaMedia,
  newId,
  SavedWords,
  useIdeas,
  useIdeasAction,
  useSavedWords,
  WordsKind,
} from '@gitroom/frontend/ours/ideas/ideas.hooks';
import {
  field, HashtagChips, link, LoadProblem, Problem, quiet, SavedWordsForm, WordsPreview,
} from '@gitroom/frontend/ours/ideas/saved.words.ui';

const Loading: FC = () => <div className="h-[140px] animate-pulse rounded-[18px] bg-newBgLineColor" aria-busy="true" />;

// where to go on from, once the card that had the focus is deleted
const toHeading = () => document.getElementById('ideas-heading')?.focus();

const Thumbnails: FC<{ media: IdeaMedia[]; onRemove?: (id: string) => void }> = ({ media, onRemove }) => {
  const directory = useMediaDirectory();
  if (!media.length) return null;
  return (
    <ul className="flex flex-wrap gap-[10px]">
      {media.map((item, index) => (
        <li key={item.id} className="relative h-[84px] w-[84px]">
          {hasExtension(item.path, 'mp4') ? (
            <VideoFrame url={directory.set(item.path)} />
          ) : (
            <img src={directory.set(item.path)} alt={item.alt || ''} className="h-full w-full rounded-[8px] object-cover" />
          )}
          {onRemove && (
            <button
              type="button"
              aria-label={`Take off photo or video ${index + 1}`}
              onClick={() => onRemove(item.id)}
              className={clsx(
                'absolute -end-[8px] -top-[8px] flex h-[28px] w-[28px] items-center justify-center rounded-full border border-newBorder bg-newBgColor', focusRing
              )}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

const IdeaForm: FC<{ idea?: Idea; onSaved: () => Promise<unknown>; onCancel?: () => void }> = ({ idea, onSaved, onCancel }) => {
  const t = useT();
  const modal = useModals();
  const action = useIdeasAction();
  const organizationId = useUser()?.orgId;
  // kept until the save is answered, so trying again never makes a second one
  const id = useRef(idea?.id ?? newId());
  const [text, setText] = useState(idea?.text ?? '');
  const [media, setMedia] = useState<IdeaMedia[]>(idea?.media ?? []);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const empty = !text.trim() && !media.length;

  const addMedia = () =>
    modal.openModal({
      title: t('media_library', 'Media Library'),
      askClose: false,
      closeOnEscape: true,
      fullScreen: true,
      size: mediaLibrarySize(),
      height: mediaLibrarySize(),
      children: (close) => (
        <MediaBox
          setMedia={(chosen) => {
            const all = [...media, ...chosen.filter((item) => !media.some((had) => had.id === item.id))];
            setMedia(all.slice(0, IDEA_MEDIA_MAX));
            setProblem(all.length > IDEA_MEDIA_MAX ? `An idea can hold up to ${IDEA_MEDIA_MAX} photos or videos.` : null);
          }}
          closeModal={close}
        />
      ),
    });

  const save = async () => {
    if (empty || saving) return;
    setSaving(true);
    const error = await action(`/ideas/${id.current}`, 'PUT', { text, mediaIds: media.map((item) => item.id), organizationId });
    if (!error && !idea) {
      id.current = newId();
      setText('');
      setMedia([]);
    }
    if (!error) await onSaved();
    setSaving(false);
    setProblem(error);
  };

  return (
    <div className="flex flex-col gap-[14px]" data-testid={idea ? 'idea-change' : 'idea-add'}>
      <textarea
        aria-label="Your idea"
        autoFocus={!!idea}
        rows={idea ? 5 : 3}
        maxLength={WORDS_MAX}
        className={field}
        // nothing typed while it saves, so nothing typed is lost
        readOnly={saving}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="A job you’ve just finished, a question customers keep asking, something new…"
      />
      <Thumbnails media={media} onRemove={saving ? undefined : (gone) => setMedia(media.filter((item) => item.id !== gone))} />
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap items-center gap-[12px]">
        <Button primary disabled={empty || saving} onClick={save}>
          {saving ? 'Saving…' : idea ? 'Save changes' : 'Save idea'}
        </Button>
        <Button disabled={saving} onClick={addMedia}>Add photos or videos</Button>
        {onCancel && <button type="button" className={quiet} disabled={saving} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
};

// Opens the usual editor with the idea in it, and marks the idea once the post
// has been saved there.
const useMakePost = (onMade: () => void) => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const action = useIdeasAction();
  const { mutate: readChannels } = useIntegrationList();
  const [busy, setBusy] = useState(false);

  const open = async (idea: Idea) => {
    if (busy) return;
    const opener = document.activeElement as HTMLElement | null;
    let saved = false;
    setBusy(true);
    const [slot, integrations] = await Promise.all([
      fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null)).catch(() => null),
      // read again, so a failure is never taken for having no channels
      readChannels().catch(() => null),
    ]);
    setBusy(false);
    if (!slot?.date || !Array.isArray(integrations)) {
      toaster.show('We couldn’t open the editor. Please try again.', 'warning');
      return;
    }
    const ready = integrations.filter((channel: any) => !channel.disabled && !channel.inBetweenSteps && !channel.refreshNeeded);
    if (!ready.length) {
      toaster.show(
        integrations.length
          ? 'None of your channels can take a post at the moment. Open your calendar to sign in to them again.'
          : 'Connect a channel in your calendar first, then make the post.',
        'warning'
      );
      return;
    }
    modal.openModal({
      id: 'add-edit-modal',
      closeOnClickOutside: false,
      removeLayout: true,
      closeOnEscape: false,
      withCloseButton: false,
      askClose: true,
      fullScreen: true,
      classNames: { modal: 'w-[100%] max-w-[1400px] text-textColor' },
      children: (
        <AddEditModal
          allIntegrations={integrations.map((p: any) => ({ ...p }))}
          integrations={integrations}
          selectedChannels={ready.length === 1 ? [ready[0].id] : []}
          onlyValues={[
            {
              content: idea.text.split('\n').map((line) => `<p>${escapeHtml(line)}</p>`).join(''),
              image: idea.media,
            },
          ]}
          reopenModal={() => open(idea)}
          // The editor also calls this when it can't tell whether a save went
          // through. Only a confirmed save closes the editor in the same step.
          mutate={() => {
            saved = true;
            setTimeout(() => { saved = false; });
          }}
          onClose={async () => {
            const confirmed = saved;
            modal.closeAll();
            if (!confirmed) {
              opener?.focus();
              return;
            }
            // the post is saved whatever happens to the mark
            await action(`/ideas/${idea.id}/used`, 'POST');
            onMade();
          }}
          date={fromUtc(slot.date)}
        />
      ),
      size: '80%',
      title: '',
    });
  };
  return { busy, open };
};

const IdeaCard: FC<{ idea: Idea; busy: boolean; onMake: () => void; onChanged: () => Promise<unknown> }> = ({
  idea,
  busy,
  onMake,
  onChanged,
}) => {
  const action = useIdeasAction();
  const words = useId();
  const [changing, setChanging] = useState(false);
  // the button to go back to once the form has gone
  const [changed, setChanged] = useState(false);
  const change = (open: boolean) => {
    setChanging(open);
    setChanged(!open);
  };
  const [problem, setProblem] = useState<string | null>(null);

  const remove = async () => {
    if (!(await deleteDialog('Posts you made from it stay in your calendar.', 'Delete idea', 'Delete this idea?', 'Keep it', true))) return;
    const error = await action(`/ideas/${idea.id}`, 'DELETE');
    if (error) {
      setProblem(error);
      return;
    }
    await onChanged();
    toHeading();
  };

  return (
    <li>
      <Card testId="idea">
        {changing ? (
          <IdeaForm
            idea={idea}
            onSaved={async () => {
              await onChanged();
              change(false);
            }}
            onCancel={() => change(false)}
          />
        ) : (
          <>
            {!!idea.text && (
              <p id={words} className="line-clamp-6 whitespace-pre-line text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{idea.text}</p>
            )}
            <Thumbnails media={idea.media} />
            {!idea.text && !idea.media.length && (
              <p className="text-[14px] leading-[1.6] text-textItemBlur">
                The photos in this idea have been deleted from your media library.
              </p>
            )}
            <Problem>{problem}</Problem>
            <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
              <Button primary={!idea.usedAt} disabled={busy} onClick={onMake}>
                {idea.usedAt ? 'Make another post' : 'Make a post'}
              </Button>
              <button type="button" autoFocus={changed} aria-describedby={words} className={quiet} onClick={() => change(true)}>Change</button>
              <button type="button" aria-describedby={words} className={quiet} onClick={remove}>Delete</button>
              <span className="ms-auto text-[13px] text-textItemBlur">
                {idea.usedAt
                  ? `Made into a post on ${newDayjs(idea.usedAt).format('DD/MM/YYYY')}`
                  : `Added ${newDayjs(idea.createdAt).format('DD/MM/YYYY')}`}
              </span>
            </div>
          </>
        )}
      </Card>
    </li>
  );
};

const IdeasTab: FC = () => {
  const { data, error, mutate } = useIdeas(useUser()?.orgId);
  const [made, setMade] = useState(false);
  const { busy, open } = useMakePost(() => {
    setMade(true);
    mutate();
  });
  if (error instanceof BusinessSwitchedError || (error && !data)) return <LoadProblem error={error} retry={mutate} />;
  if (!data) return <Loading />;
  if (!data.on) return <SwitchedOff />;
  const fresh = data.ideas.filter((idea) => !idea.usedAt);
  const used = data.ideas.filter((idea) => idea.usedAt);
  const list = (ideas: Idea[]) => (
    <ul className="flex flex-col gap-[14px]">
      {ideas.map((idea) => (
        <IdeaCard
          key={idea.id}
          idea={idea}
          busy={busy}
          onMake={() => {
            setMade(false);
            open(idea);
          }}
          onChanged={() => mutate()}
        />
      ))}
    </ul>
  );
  return (
    <>
      {error && <LoadProblem error={error} retry={mutate} />}
      {made && (
        <div role="status">
          <Notice testId="idea-made">
            Your post is saved in your calendar. <Link href="/launches" className={link}>Open your calendar</Link>
          </Notice>
        </div>
      )}
      <Card>
        <h2 className="text-[17px] font-[600]">Jot down an idea</h2>
        <IdeaForm onSaved={() => mutate()} />
      </Card>
      {fresh.length ? (
        list(fresh)
      ) : (
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          {used.length ? 'You’ve made a post from every idea.' : 'Your ideas will wait here until you’re ready to make a post.'}
        </p>
      )}
      {!!used.length && (
        <section className="flex flex-col gap-[14px]">
          <h2 className="text-[17px] font-[600]">Already made into posts</h2>
          {list(used)}
        </section>
      )}
    </>
  );
};

const WordsCard: FC<{ saved: SavedWords; onChanged: () => Promise<unknown> }> = ({ saved, onChanged }) => {
  const action = useIdeasAction();
  const words = useId();
  const [changing, setChanging] = useState(false);
  // the button to go back to once the form has gone
  const [changed, setChanged] = useState(false);
  const change = (open: boolean) => {
    setChanging(open);
    setChanged(!open);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const hashtags = saved.kind === 'HASHTAGS';

  const remove = async () => {
    if (
      !(await deleteDialog(
        'Posts you’ve already used it in stay as they are.',
        hashtags ? 'Delete hashtags' : 'Delete caption',
        hashtags ? 'Delete this hashtag group?' : 'Delete this caption?',
        'Keep it',
        true
      ))
    ) return;
    const error = await action(`/saved-words/${saved.id}`, 'DELETE');
    if (error) {
      setProblem(error);
      return;
    }
    await onChanged();
    toHeading();
  };

  return (
    <li>
      <Card testId="saved-words">
        {changing ? (
          <SavedWordsForm
            kind={saved.kind}
            saved={saved}
            onSaved={async () => {
              await onChanged();
              change(false);
            }}
            onCancel={() => change(false)}
          />
        ) : (
          <>
            {hashtags ? (
              <div id={words} className="flex flex-col gap-[10px]">
                {!!saved.name && <span className="text-[15px] font-[600] [overflow-wrap:anywhere]">{saved.name}</span>}
                <HashtagChips tags={saved.text.split(' ')} />
              </div>
            ) : (
              <div id={words}><WordsPreview name={saved.name} text={saved.text} /></div>
            )}
            <Problem>{problem}</Problem>
            <div className="flex items-center gap-[16px]">
              <button type="button" autoFocus={changed} aria-describedby={words} className={quiet} onClick={() => change(true)}>Change</button>
              <button type="button" aria-describedby={words} className={quiet} onClick={remove}>Delete</button>
            </div>
          </>
        )}
      </Card>
    </li>
  );
};

const WordsTab: FC<{ kind: WordsKind }> = ({ kind }) => {
  const { data, error, mutate } = useSavedWords(useUser()?.orgId);
  const [adding, setAdding] = useState(false);
  // the button to go back to once the form has gone
  const [added, setAdded] = useState(false);
  const done = () => {
    setAdding(false);
    setAdded(true);
  };
  if (error instanceof BusinessSwitchedError || (error && !data)) return <LoadProblem error={error} retry={mutate} />;
  if (!data) return <Loading />;
  if (!data.on) return <SwitchedOff />;
  const words = data.words.filter((saved) => saved.kind === kind);
  const hashtags = kind === 'HASHTAGS';
  return (
    <>
      {error && <LoadProblem error={error} retry={mutate} />}
      <p className="text-[15px] leading-[1.6]">
        {hashtags
          ? 'Save the hashtags you use together, then add the whole group to a post in one go.'
          : 'Save words you use often, such as your opening hours or how to book, then add them to a post in one go.'}{' '}
        When you’re writing a post, choose the Saved words button under the text.
      </p>
      {adding ? (
        <Card>
          <SavedWordsForm
            kind={kind}
            onSaved={async () => {
              await mutate();
              done();
            }}
            onCancel={done}
          />
        </Card>
      ) : (
        <div>
          <Button primary={!words.length} focus={added} onClick={() => setAdding(true)}>
            {hashtags ? 'New hashtag group' : 'New caption'}
          </Button>
        </div>
      )}
      <ul className="flex flex-col gap-[14px]">
        {words.map((saved) => <WordsCard key={saved.id} saved={saved} onChanged={() => mutate()} />)}
      </ul>
    </>
  );
};

const SwitchedOff: FC = () => <Notice testId="ideas-off">Ideas aren’t available at the moment.</Notice>;

const TABS = [
  { key: 'ideas', title: 'Ideas' },
  { key: 'captions', title: 'Captions' },
  { key: 'hashtags', title: 'Hashtags' },
] as const;

export const IdeasPage: FC = () => {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('ideas');
  return (
    <Shell>
      <header className="flex flex-col gap-[8px]">
        <h1 id="ideas-heading" tabIndex={-1} className={clsx('k-display rounded-[4px] text-[28px] leading-[1.15]', focusRing)}>Ideas and saved words</h1>
        <p className="text-[15px] leading-[1.6]">
          Jot down ideas when they come to you, and keep the captions and hashtags you use again and again.
        </p>
      </header>
      <div role="group" aria-label="What to show" className="flex gap-[8px]">
        {TABS.map(({ key, title }) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            className={clsx(
              'min-h-[40px] rounded-full border px-[16px] text-[14px] font-[600]',
              tab === key ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder hover:bg-newBgLineColor', focusRing
            )}
          >
            {title}
          </button>
        ))}
      </div>
      {/* all kept, so looking at another one loses nothing half-written */}
      {TABS.map(({ key }) => (
        <div key={key} className={tab === key ? 'flex flex-col gap-[28px]' : 'hidden'}>
          {key === 'ideas' ? <IdeasTab /> : <WordsTab kind={key === 'captions' ? 'CAPTION' : 'HASHTAGS'} />}
        </div>
      ))}
    </Shell>
  );
};
