'use client';
// OURS: "Turn this photo into an advert" (22/12/2026). The owner picks a look
// and a shape and types the words; the advert becomes a photo of its own in
// "Your photos". AI only makes the setting: what they sell stays exactly as
// they photographed it, and their words are drawn by us, so changing them
// later is free. An advert's own screen shows it as posts will.
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { PrimarySmallButton, SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { usePhotoImage } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { formatDate } from '@gitroom/frontend/ours/plans/plan.ui';
import { Badge, fieldClass, LogoField, Notice, WordsFields } from '@gitroom/frontend/ours/photos/photo.ui';
import { PhotoWordsForm } from '@gitroom/frontend/ours/photos/photo.words';
import {
  madeLabel,
  Photo,
  photoShown,
  PhotosOn,
  PhotosOverview,
  SendPhoto,
} from '@gitroom/frontend/ours/photos/photos.hooks';

type Options = NonNullable<PhotosOn['adverts']>;

// what stands between the owner and this advert, or what it will use
const creditNote = (credits: Options['credits'], needed: number) => {
  const { used, limit, resetsOn } = credits;
  const left = limit - used;
  const short = needed > left;
  if (!limit) {
    return short ? 'AI credits aren’t available on your plan yet. “Your photo as it is” doesn’t need any.' : '';
  }
  return [
    `${left} of ${limit} AI credits left ${resetsOn ? 'this month' : 'in your free trial'}.`,
    short && resetsOn ? `You get more on ${formatDate(resetsOn)}.` : '',
    'If an advert doesn’t work, its credits go back.',
  ]
    .filter(Boolean)
    .join(' ');
};

// The look and shape, and for a new advert its words.
export const PhotoAdvertForm: FC<{
  photo: Photo;
  options: Options;
  words: PhotosOn['words'];
  brandColour: string;
  // no room for another photo
  full: boolean;
  maxPhotos: number;
  busy: boolean;
  send: SendPhoto;
  onStarted?: (next: PhotosOverview) => void;
}> = ({ photo, options, words, brandColour, full, maxPhotos, busy, send, onStarted }) => {
  const again = !!photo.advert;
  const [lookKey, setLook] = useState<string>(photo.advert?.look || options.looks[0].key);
  const [shape, setShape] = useState<string>(photo.advert?.shape || options.shapes[0].key);
  const [text, setText] = useState('');
  const [line, setLine] = useState('');
  const [logo, setLogo] = useState(false);
  const making = photo.edit?.status === 'EDITING';
  const look = options.looks.find((l) => l.key === lookKey) || options.looks[0];
  const short = look.credits > options.credits.limit - options.credits.used;
  const blocked =
    again && photo.editsLeft === 0
      ? 'This advert has had all its tries. Make a new one from your photo instead.'
      : !again && full
        ? `You have ${maxPhotos} photos. Delete one you no longer need to make an advert.`
        : null;

  const make = async () => {
    const next = await send(
      `/ours/photos/${photo.id}/advert`,
      {
        method: 'POST',
        body: JSON.stringify({
          look: look.key,
          shape,
          ...(again || !words
            ? {}
            : {
                words: {
                  text: text.trim(),
                  line: line.trim(),
                  place: words.places[0].key,
                  style: words.styles[0].key,
                  logo: logo && words.hasLogo,
                },
              }),
        }),
      },
      'We couldn’t start the advert. Please try again.'
    );
    if (next) onStarted?.(next);
  };

  return (
    <div className="flex flex-col gap-[16px]">
      <fieldset className="flex flex-col gap-[6px]" disabled={busy || making}>
        <legend className="mb-[6px] text-[13px] text-textItemBlur">Look</legend>
        <div className="grid grid-cols-2 gap-[8px] mobile:grid-cols-1">
          {options.looks.map((l) => (
            <label
              key={l.key}
              className={clsx(
                'flex cursor-pointer items-start gap-[10px] rounded-[10px] border bg-newBgColor p-[10px]',
                l.key === look.key ? 'border-btnPrimary ring-1 ring-btnPrimary' : 'border-newBorder'
              )}
            >
              <input
                type="radio"
                name={`advert-look-${photo.id}`}
                checked={l.key === look.key}
                onChange={() => setLook(l.key)}
                className="mt-[3px] shrink-0 accent-btnPrimary"
                data-testid={`advert-look-${l.key}`}
              />
              <span
                className="h-[40px] w-[32px] shrink-0 overflow-hidden rounded-[6px] border border-newBorder"
                style={{ background: l.ground || brandColour }}
                aria-hidden="true"
              >
                {!l.credits && <img src={photo.originalPath} alt="" className="h-full w-full object-cover" />}
              </span>
              <span className="flex min-w-0 flex-col gap-[2px]">
                <span className="text-[14px] font-[600]">{l.label}</span>
                <span className="text-[13px] leading-[1.5] text-textItemBlur">{l.hint}</span>
                <span className="text-[13px]">{l.credits ? `${l.credits} credits` : 'No credits needed'}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-end gap-[12px]">
        <label className="flex flex-col gap-[6px]">
          <span className="text-[13px] text-textItemBlur">Shape</span>
          <select
            value={shape}
            disabled={busy || making}
            onChange={(e) => setShape(e.target.value)}
            data-testid="advert-shape"
            className={fieldClass}
          >
            {options.shapes.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {!again && words && (
          <WordsFields
            options={words}
            label="Headline"
            text={text}
            onText={setText}
            line={line}
            onLine={setLine}
            placeholders={['Handmade candles', '£12 each, in the shop and online']}
            disabled={busy}
            className="min-w-0 flex-1 basis-[220px]"
            testId="advert"
          />
        )}
      </div>
      {!again && words && (
        <LogoField hasLogo={words.hasLogo} checked={logo} onChange={setLogo} disabled={busy} testId="advert-logo" />
      )}

      <div className="flex flex-wrap items-center gap-[12px]">
        <PrimarySmallButton
          onClick={make}
          disabled={busy || making || short || !!blocked}
          testId="advert-make"
        >
          {making ? 'Making your advert…' : again ? 'Make it again' : 'Make advert'}
          {!making && look.credits ? ` (${look.credits} credits)` : ''}
        </PrimarySmallButton>
        <span className="min-w-0 flex-1 basis-[220px] text-[13px] leading-[1.5] text-textItemBlur" data-testid="advert-credits">
          {blocked || creditNote(options.credits, look.credits)}
        </span>
      </div>
      <p className="text-[13px] leading-[1.6] text-textItemBlur" data-testid="advert-ai-note">
        {options.demo
          ? 'Demo mode: no AI photo service is connected, so an advert shows your whole photo on a plain background, made without AI.'
          : 'AI only cuts out what you’re selling and makes the setting around it. Those adverts are labelled “made with AI” on Facebook and Instagram.'}{' '}
        Nothing is posted until you say so.
      </p>
    </div>
  );
};

// Closed until asked for, so the photo's own screen stays short. Open when an
// advert has never been made, as trying again is all there is to do with it.
export const PhotoAdvertCard: FC<React.ComponentProps<typeof PhotoAdvertForm>> = (props) => {
  const { advert, useEdited, edit } = props.photo;
  const [asked, setAsked] = useState(false);
  const open = asked || (!!advert && !useEdited && edit?.status === 'FAILED');
  return (
    <div className="flex flex-col gap-[16px] rounded-[12px] bg-newBgColorInner p-[16px]" data-testid="photo-advert">
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex min-w-0 flex-1 basis-[260px] flex-col gap-[4px]">
          <h3 className="text-[14px] font-[600]">{advert ? 'Try another look' : 'Turn this photo into an advert'}</h3>
          <p className="text-[13px] leading-[1.6] text-textItemBlur">
            {advert
              ? 'The new one takes this one’s place, with the same words.'
              : 'What you’re selling stays exactly as you photographed it, in a clean setting with your words. It’s added to your photos, and this one doesn’t change.'}
          </p>
        </div>
        {!open && (
          <SecondaryButton onClick={() => setAsked(true)} disabled={props.busy || edit?.status === 'EDITING'} testId="photo-advert-open">
            Choose a look
          </SecondaryButton>
        )}
      </div>
      {open && <PhotoAdvertForm {...props} />}
    </div>
  );
};

// An advert's own screen: the finished picture, its words, and another look.
export const AdvertDetail: FC<
  Omit<React.ComponentProps<typeof PhotoAdvertForm>, 'options'> & {
    options: PhotosOn['adverts'];
    // what to do with the finished advert, under its picture
    children?: ReactNode;
    onUnsaved?: (unsaved: boolean) => void;
  }
> = ({ photo, options, words, brandColour, children, onUnsaved, ...props }) => {
  const making = photo.edit?.status === 'EDITING';
  const ready = photo.useEdited;
  const { data: image, error } = usePhotoImage(photo.id, ready ? photo.version : null);
  // the picture without its words while the finished one loads
  const src = image || (error ? null : photoShown(photo));
  // said to screen readers when one being made is ready
  const wasMaking = useRef(making);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    if (making) setFinished(false);
    else if (wasMaking.current) setFinished(photo.edit?.status === 'READY');
    wasMaking.current = making;
  }, [making]);
  return (
    <>
      <figure className="flex flex-col gap-[8px]" data-testid="advert">
        <div className="flex h-[420px] items-center justify-center overflow-hidden rounded-[12px] border border-newBorder bg-newBgColorInner mobile:h-[340px]">
          {ready ? (
            src ? (
              <img
                src={src}
                alt={`Your advert${photo.words?.text ? ` with the words “${photo.words.text}”` : ''}`}
                className="max-h-full max-w-full object-contain"
                data-testid={image ? 'advert-image' : undefined}
              />
            ) : (
              <span className="px-[16px] text-center text-[13px] text-textItemBlur">We couldn’t show this advert.</span>
            )
          ) : making ? (
            <div className="flex flex-col items-center gap-[8px] px-[16px] text-center" aria-live="polite" data-testid="advert-making">
              <span className="h-[10px] w-[10px] animate-pulse rounded-full bg-btnPrimary" />
              <span className="text-[14px]">Making your advert</span>
              <span className="text-[13px] text-textItemBlur">This usually takes about a minute. You can leave this page.</span>
            </div>
          ) : (
            <span className="px-[16px] text-center text-[13px] text-textItemBlur">This advert wasn’t made. You can try again below.</span>
          )}
        </div>
        <figcaption className="flex flex-wrap items-center gap-[8px] text-[14px] font-[600]">
          Your advert
          {ready && <Badge testId="advert-badge">{madeLabel(photo)}</Badge>}
          {ready && <span className="text-[13px] font-[400] text-textItemBlur">As your posts will show it</span>}
        </figcaption>
      </figure>
      <span role="status" className="sr-only">
        {finished ? 'Your advert is ready.' : ''}
      </span>
      {making && ready && (
        <Notice testId="advert-making-again">Making your advert again. This one stays until the new one is ready.</Notice>
      )}
      {photo.edit?.status === 'FAILED' && photo.edit.error && (
        <Notice role="alert" testId="advert-failed">
          {photo.edit.error}
        </Notice>
      )}
      {children}
      {words && (
        <PhotoWordsForm
          photo={photo}
          options={words}
          brandColour={brandColour}
          busy={props.busy}
          send={props.send}
          onUnsaved={onUnsaved}
        />
      )}
      {options && (
        <PhotoAdvertCard {...props} photo={photo} options={options} words={words} brandColour={brandColour} />
      )}
    </>
  );
};
