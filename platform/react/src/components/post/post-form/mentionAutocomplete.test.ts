import { describe, expect, it } from 'vitest';

import { mentionTriggerFrom } from './mentionAutocomplete';

describe('mentionTriggerFrom', () => {
  it('matches a bare @ at line start', () => {
    expect(mentionTriggerFrom('@')).toEqual({ query: '', tokenStart: 0 });
  });

  it('matches a partial handle', () => {
    expect(mentionTriggerFrom('hello @an')).toEqual({
      query: 'an',
      tokenStart: 6,
    });
  });

  it('matches a bare @ after whitespace', () => {
    expect(mentionTriggerFrom('say @')).toEqual({ query: '', tokenStart: 4 });
  });

  it('matches a complete remote identity (handle@domain.tld)', () => {
    expect(mentionTriggerFrom('hello @ada@mastodon.social')).toEqual({
      query: 'ada@mastodon.social',
      tokenStart: 6,
    });
  });

  it('searches a partially typed remote identity as a plain handle', () => {
    // No dot in the domain fragment yet, so the live token is searched as
    // a plain handle until `@ada@ex.` completes.
    expect(mentionTriggerFrom('hello @ada@ex')).toEqual({
      query: 'ex',
      tokenStart: 10,
    });
  });

  it('matches handles with dashes and underscores', () => {
    expect(mentionTriggerFrom('@a_d-x')).toEqual({
      query: 'a_d-x',
      tokenStart: 0,
    });
  });

  it('does not trigger when @ is preceded by a word character (local)', () => {
    expect(mentionTriggerFrom('email me@ada')).toEqual({
      query: 'ada',
      tokenStart: 8,
    });
  });

  it('does not trigger after whitespace closes the token', () => {
    expect(mentionTriggerFrom('@ada ')).toBeNull();
  });

  it('matches a token opened right after punctuation', () => {
    // `(` is not a word character, so the token is live — the RN input and
    // the old web textarea behaved the same way.
    expect(mentionTriggerFrom('(@ada')).toEqual({
      query: 'ada',
      tokenStart: 1,
    });
  });

  it('does not trigger on plain text without @', () => {
    expect(mentionTriggerFrom('hello world')).toBeNull();
  });

  it('does not trigger on empty text', () => {
    expect(mentionTriggerFrom('')).toBeNull();
  });

  it('does not trigger on a bare domain token without a handle', () => {
    // `mastodon.social` contains a dot, so the federated pattern's handle
    // part cannot match; the local pattern stops at the first `.`.
    expect(mentionTriggerFrom('@mastodon.social')).toBeNull();
  });
});
