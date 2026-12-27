'use client';
// OURS: post editor settings for TikTok, built to TikTok's Content Sharing
// Guidelines ("Required UX"), which TikTok's app review and audit check:
// https://developers.tiktok.com/docs/en/content-sharing-guidelines
// Replaces upstream's tiktok.provider.tsx for the `tiktok` channel by one
// marked line in components/new-launch/providers/show.all.providers.tsx.
// Upstream's panel pre-selects "Public" and "Allow comments", ignores the
// creator's own settings and shows the Music Usage Confirmation only with a
// disclosure, all of which TikTok's guidelines rule out.
import { FC, ReactNode, useEffect, useMemo } from 'react';
import clsx from 'clsx';
import {
  PostComment,
  withProvider,
} from '@gitroom/frontend/components/new-launch/providers/high.order.provider';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { TiktokPreview } from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.preview';
import { Select } from '@gitroom/react/form/select';
import { Checkbox } from '@gitroom/react/form/checkbox';
import { Input } from '@gitroom/react/form/input';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { useBlockPosting } from '@gitroom/frontend/ours/editor/posting.block';
import {
  useTiktokCreatorInfo,
  useVideoDuration,
} from '@gitroom/frontend/ours/tiktok/tiktok.hooks';
import {
  OursTikTokDto,
  TIKTOK_BRANDED_NOT_PRIVATE,
  TIKTOK_CANNOT_POST_NOW,
  TIKTOK_PROMOTES_REQUIRED,
  TIKTOK_VIDEO_TOO_LONG,
} from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.settings.dto';

const MUSIC_USAGE_URL =
  'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
const BRANDED_CONTENT_POLICY_URL =
  'https://www.tiktok.com/legal/page/global/bc-policy/en';

// The shared hollow checkbox draws a white tick on a near-white box in the
// light theme; the button text colour keeps the tick visible in both themes.
const TICK = '!text-textColor';

const Note: FC<{ children: ReactNode; tone?: 'info' | 'warning' }> = ({
  children,
  tone = 'info',
}) => (
  <div
    className={clsx(
      'p-[10px] rounded-[10px] text-[13px] text-balance',
      tone === 'warning' ? 'border border-red-400 text-red-400' : 'bg-tableBorder'
    )}
  >
    {children}
  </div>
);

// A form checkbox TikTok may switch off for this creator: greyed out, never
// ticked, with the reason beside it.
const Interaction: FC<{
  name: string;
  label: string;
  disabled: boolean;
  disabledReason: string;
}> = ({ name, label, disabled, disabledReason }) => {
  const { register } = useSettings();
  return (
    <div
      className={clsx('flex flex-col gap-[4px]', disabled && 'opacity-50')}
      title={disabled ? disabledReason : undefined}
    >
      <div className={clsx(disabled && 'pointer-events-none')}>
        <Checkbox
          variant="hollow"
          className={TICK}
          label={label}
          {...register(name, { value: false })}
          disabled={disabled}
        />
      </div>
      {disabled && (
        <div className="text-[12px] text-textItemBlur">{disabledReason}</div>
      )}
    </div>
  );
};

const TikTokSettings: FC<{ values?: any }> = () => {
  const t = useT();
  const { register, watch, setValue } = useSettings();
  const { value, integration } = useIntegration();
  const { data: creator, isLoading } = useTiktokCreatorInfo();
  const brandedNotPrivate = t(
    'ours_tiktok_branded_not_private',
    TIKTOK_BRANDED_NOT_PRIVATE
  );

  const media = value?.[0]?.image || [];
  const videoPath = media.find((p) => (p?.path?.indexOf?.('mp4') ?? -1) > -1)?.path;
  const isVideo = !!videoPath;
  const isPhoto = media.length > 0 && !isVideo;
  const duration = useVideoDuration(videoPath);

  const privacyLevel = watch('privacy_level');
  const postingMethod = watch('content_posting_method');
  const autoAddMusic = watch('autoAddMusic');
  const disclose = !!watch('disclose');
  const yourBrand = !!watch('brand_organic_toggle');
  const brandedContent = !!watch('brand_content_toggle');

  const info =
    creator && typeof creator === 'object' && 'privacyLevelOptions' in creator
      ? creator
      : undefined;
  // Anything else that isn't creator info (a network error, an error body)
  // counts as "couldn't load".
  const failure =
    creator && typeof creator === 'object' && 'reason' in creator
      ? creator.reason
      : !!integration?.id && !isLoading && !info
      ? 'unavailable'
      : undefined;
  const options = info?.privacyLevelOptions || [];
  const audited = !!info?.audited;

  const privacyLabels: Record<string, string> = {
    PUBLIC_TO_EVERYONE: t('ours_tiktok_privacy_everyone', 'Everyone'),
    MUTUAL_FOLLOW_FRIENDS: t('ours_tiktok_privacy_friends', 'Friends'),
    FOLLOWER_OF_CREATOR: t('ours_tiktok_privacy_followers', 'Followers'),
    SELF_ONLY: t('ours_tiktok_privacy_only_me', 'Only me'),
  };

  // Always published directly; TikTok's photo auto-music stays off. Watched,
  // not set once, because the form loads a saved post's values after mount.
  useEffect(() => {
    if (postingMethod !== 'DIRECT_POST') {
      setValue('content_posting_method', 'DIRECT_POST', { shouldValidate: true });
    }
  }, [postingMethod]);
  useEffect(() => {
    if (autoAddMusic !== 'no') {
      setValue('autoAddMusic', 'no');
    }
  }, [autoAddMusic]);

  // A saved choice TikTok no longer offers for this account is cleared, so
  // the owner picks again.
  useEffect(() => {
    if (info && privacyLevel && !options.includes(privacyLevel)) {
      setValue('privacy_level', '', { shouldValidate: true });
    }
  }, [info, privacyLevel]);

  // What the creator turned off in TikTok can't be on here.
  useEffect(() => {
    if (!info) return;
    if (info.commentDisabled) setValue('comment', false);
    if (info.duetDisabled) setValue('duet', false);
    if (info.stitchDisabled) setValue('stitch', false);
  }, [info]);

  // Duet, Stitch and the AI label are video-only on TikTok.
  useEffect(() => {
    if (isPhoto) {
      setValue('duet', false);
      setValue('stitch', false);
      setValue('video_made_with_ai', false);
    }
  }, [isPhoto]);

  // Turning the disclosure off clears both choices.
  useEffect(() => {
    if (!disclose) {
      setValue('brand_organic_toggle', false);
      setValue('brand_content_toggle', false, { shouldValidate: true });
    }
  }, [disclose]);

  const brandedBlocked = privacyLevel === 'SELF_ONLY';
  useEffect(() => {
    if (brandedBlocked && brandedContent) {
      setValue('brand_content_toggle', false, { shouldValidate: true });
    }
  }, [brandedBlocked]);

  const tooLong = useMemo(
    () =>
      !!info?.maxVideoPostDurationSec &&
      !!duration &&
      duration > info.maxVideoPostDurationSec,
    [info, duration]
  );

  // A post TikTok would refuse can't be saved (checked by OursTikTokDto).
  const cannotPost = failure === 'cannot_post';
  useEffect(() => {
    setValue('video_too_long', tooLong, { shouldValidate: true });
  }, [tooLong]);
  useEffect(() => {
    setValue('cannot_post_now', cannotPost, { shouldValidate: true });
  }, [cannotPost]);

  // The post buttons are grey while TikTok says no, the video is too long or
  // the disclosure is unfinished. The rest is checked on saving.
  const cannotPostNow = t('ours_tiktok_cannot_post', TIKTOK_CANNOT_POST_NOW);
  const promotesRequired = t(
    'ours_tiktok_promotes_required',
    TIKTOK_PROMOTES_REQUIRED
  );
  useBlockPosting(
    integration?.id,
    cannotPost
      ? cannotPostNow
      : tooLong
      ? t('ours_tiktok_too_long_short', TIKTOK_VIDEO_TOO_LONG)
      : disclose && !yourBrand && !brandedContent
      ? promotesRequired
      : undefined
  );

  const label = useMemo(() => {
    if (!disclose) return '';
    if (brandedContent) {
      return t(
        'ours_tiktok_label_paid_partnership',
        'Your photo/video will be labelled as "Paid partnership".'
      );
    }
    if (yourBrand) {
      return t(
        'ours_tiktok_label_promotional',
        'Your photo/video will be labelled as "Promotional content".'
      );
    }
    return '';
  }, [disclose, yourBrand, brandedContent]);

  const disabledInTiktok = t(
    'ours_tiktok_disabled_in_settings',
    'Turned off in this account’s TikTok settings.'
  );

  return (
    <div className="flex flex-col gap-[18px]">
      {/* whose account this goes to, from a fresh creator info call */}
      {isLoading && (
        <div className="text-[14px] text-textItemBlur">
          {t('ours_tiktok_loading', 'Checking your TikTok account…')}
        </div>
      )}
      {info && (
        <div className="flex items-center gap-[10px] text-[14px]">
          {!!info.avatar && (
            <img
              src={info.avatar}
              alt=""
              className="w-[32px] h-[32px] rounded-full"
            />
          )}
          <div>
            {t('ours_tiktok_posting_to', 'Posting to')}{' '}
            <strong>{info.nickname}</strong>
            {!!info.username && (
              <span className="text-textItemBlur"> @{info.username}</span>
            )}
          </div>
        </div>
      )}
      {!!failure && (
        <Note tone="warning">
          {failure === 'cannot_post'
            ? cannotPostNow
            : failure === 'reconnect'
            ? t(
                'ours_tiktok_reconnect',
                'We can’t reach this TikTok account. Please reconnect it from your channels.'
              )
            : t(
                'ours_tiktok_unavailable',
                'We couldn’t load this account’s TikTok settings. Please close and reopen this post.'
              )}
        </Note>
      )}

      {info && !audited && (
        <Note>
          {t(
            'ours_tiktok_private_until_audit',
            'Until TikTok approves {{brand}} for public posts, TikTok posts can only be seen by you, and your TikTok account must be set to private.',
            { brand: brand.name }
          )}
        </Note>
      )}

      {tooLong && (
        <Note tone="warning">
          {t(
            'ours_tiktok_video_too_long',
            'This video is {{length}} seconds long. This TikTok account can post videos of up to {{max}} seconds.',
            {
              length: String(Math.round(duration || 0)),
              max: String(info?.maxVideoPostDurationSec),
            }
          )}
        </Note>
      )}

      {isPhoto && (
        <Input
          label={t('ours_tiktok_title', 'Title')}
          {...register('title')}
          maxLength={90}
        />
      )}

      <Select
        label={t('ours_tiktok_who_can_see', 'Who can see this post?')}
        disabled={!info}
        {...register('privacy_level')}
      >
        <option value="">{t('ours_tiktok_choose', 'Choose…')}</option>
        {options.map((option) => (
          <option
            key={option}
            value={option}
            disabled={option === 'SELF_ONLY' && brandedContent}
            title={
              option === 'SELF_ONLY' && brandedContent
                ? brandedNotPrivate
                : undefined
            }
          >
            {privacyLabels[option] || option}
          </option>
        ))}
      </Select>

      <div className="flex flex-col gap-[12px]">
        <div className="text-[14px]">
          {t('ours_tiktok_allow_users_to', 'Allow people to')}
        </div>
        <div className="flex flex-wrap gap-[24px]">
          <Interaction
            name="comment"
            label={t('ours_tiktok_comment', 'Comment')}
            disabled={!info || info.commentDisabled}
            disabledReason={disabledInTiktok}
          />
          {!isPhoto && (
            <>
              <Interaction
                name="duet"
                label={t('ours_tiktok_duet', 'Duet')}
                disabled={!info || info.duetDisabled}
                disabledReason={disabledInTiktok}
              />
              <Interaction
                name="stitch"
                label={t('ours_tiktok_stitch', 'Stitch')}
                disabled={!info || info.stitchDisabled}
                disabledReason={disabledInTiktok}
              />
            </>
          )}
        </div>
      </div>

      {!isPhoto && (
        <div className="flex flex-col gap-[4px]">
          <Checkbox
            variant="hollow"
            className={TICK}
            label={t('ours_tiktok_ai', 'Made with AI')}
            {...register('video_made_with_ai', { value: false })}
          />
          <div className="text-[12px] text-textItemBlur">
            {t(
              'ours_tiktok_ai_help',
              'TikTok adds an "AI-generated" label to the video.'
            )}
          </div>
        </div>
      )}

      <hr className="border-newTableBorder" />

      {/* commercial content disclosure (guidelines 5.3 and 5.4) */}
      <div className="flex flex-col gap-[10px]">
        <Checkbox
          variant="hollow"
          className={TICK}
          label={t(
            'ours_tiktok_disclose',
            'This post promotes a brand, product or service'
          )}
          {...register('disclose', { value: false })}
        />
        <div className="text-[12px] text-textItemBlur text-balance">
          {t(
            'ours_tiktok_disclose_help',
            'Turn this on if the post promotes goods or services in exchange for something of value. It could promote yourself, a third party, or both.'
          )}
        </div>
      </div>

      {disclose && (
        <div className="flex flex-col gap-[14px] ps-[20px]">
          <div className="flex flex-col gap-[4px]">
            <Checkbox
              variant="hollow"
              className={TICK}
              label={t('ours_tiktok_your_brand', 'Your brand')}
              {...register('brand_organic_toggle', { value: false })}
            />
            <div className="text-[12px] text-textItemBlur">
              {t(
                'ours_tiktok_your_brand_help',
                'You are promoting yourself or your own business. TikTok labels the post "Promotional content".'
              )}
            </div>
          </div>
          <div
            className={clsx('flex flex-col gap-[4px]', brandedBlocked && 'opacity-50')}
            title={brandedBlocked ? brandedNotPrivate : undefined}
          >
            <div className={clsx(brandedBlocked && 'pointer-events-none')}>
              <Checkbox
                variant="hollow"
                className={TICK}
                label={t('ours_tiktok_branded_content', 'Branded content')}
                {...register('brand_content_toggle', { value: false })}
                disabled={brandedBlocked}
              />
            </div>
            <div className="text-[12px] text-textItemBlur">
              {brandedBlocked
                ? brandedNotPrivate
                : t(
                    'ours_tiktok_branded_content_help',
                    'You are promoting another brand or a third party. TikTok labels the post "Paid partnership".'
                  )}
            </div>
          </div>
          {label ? (
            <div className="text-[13px]">{label}</div>
          ) : (
            <div className="text-[13px] text-red-400">
              {promotesRequired}
            </div>
          )}
        </div>
      )}

      <hr className="border-newTableBorder" />

      {/* consent declaration, always shown before posting (guideline 5.5) */}
      <div className="text-[13px] text-balance">
        {brandedContent ? (
          <>
            {t('ours_tiktok_by_posting_agree', 'By posting, you agree to TikTok’s')}{' '}
            <a
              href={BRANDED_CONTENT_POLICY_URL}
              target="_blank"
              rel="noreferrer"
              className="underline hover:no-underline"
            >
              {t('ours_tiktok_branded_content_policy', 'Branded Content Policy')}
            </a>{' '}
            {t('ours_tiktok_and', 'and')}{' '}
          </>
        ) : (
          <>{t('ours_tiktok_by_posting_agree', 'By posting, you agree to TikTok’s')} </>
        )}
        <a
          href={MUSIC_USAGE_URL}
          target="_blank"
          rel="noreferrer"
          className="underline hover:no-underline"
        >
          {t('ours_tiktok_music_usage', 'Music Usage Confirmation')}
        </a>
        .
      </div>
      <div className="text-[12px] text-textItemBlur text-balance">
        {t(
          'ours_tiktok_processing',
          'After it’s published, your post can take a few minutes to process and appear on your TikTok profile.'
        )}
      </div>
    </div>
  );
};

export default withProvider({
  postComment: PostComment.COMMENT,
  minimumCharacters: [],
  SettingsComponent: TikTokSettings,
  comments: false,
  CustomPreviewComponent: TiktokPreview,
  dto: OursTikTokDto,
  maximumCharacters: 2000,
});
