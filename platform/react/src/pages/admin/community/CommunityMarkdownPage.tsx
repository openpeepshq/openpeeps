import { useState } from 'react';
import type { CommunityConfig } from '@openpeepshq/common/types';
import { useT, useSetPageHeader } from '../../../index';
import { Markdown } from '../../../lib/Markdown';
import { OpenpeepsRichMarkdownInput } from '../../../components';
import { Button, Toast, deepGet, deepSet } from '@openpeepshq/react-ui';
import { useCommunityConfig } from './useCommunityConfig';
import { apiErrorMessage } from '../../../lib/apiErrorMessage';

export interface CommunityMarkdownPageProps {
  /** Config path to the markdown field, e.g. `['content', 'welcomePage']`. */
  path: ['content', keyof NonNullable<CommunityConfig['content']>];
  titleKey: string;
  descriptionKey: string;
}

export function CommunityMarkdownPage({
  path,
  titleKey,
  descriptionKey,
}: CommunityMarkdownPageProps) {
  const t = useT();
  const { isLoading, base, draft, save } = useCommunityConfig();
  const [content, setContent] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useSetPageHeader(t(titleKey));

  const stored = base ? ((deepGet(base, path) as string) ?? '') : '';
  const value = content ?? stored;

  const handleSubmit = async () => {
    if (!draft) return;
    setStatus(null);
    deepSet(draft, path, value);
    try {
      await save(draft);
      setStatus({
        type: 'success',
        message: t('configuration.community.updateSuccess'),
      });
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, t) });
    }
  };

  if (isLoading || !draft) {
    return (
      <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">
        {t('common.states.loading', { defaultValue: 'Loading…' })}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <Markdown
        source={t(descriptionKey)}
        className="pb-2 pt-4 text-sm text-muted-foreground"
      />
      <OpenpeepsRichMarkdownInput
        value={value}
        maxLength={10000}
        className="min-h-[30rem]"
        onChange={setContent}
      />
      <Button
        variant="default"
        action={handleSubmit}
        title={t('common.actions.save', { defaultValue: 'Save' })}
      >
        {t('common.actions.save', { defaultValue: 'Save' })}
      </Button>
      {status ? (
        <Toast variant={status.type} onDismiss={() => setStatus(null)}>
          {status.message}
        </Toast>
      ) : null}
    </div>
  );
}
