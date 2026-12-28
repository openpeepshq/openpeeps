import assert from 'node:assert/strict';
import type { CommunityConfig } from '@openpeepshq/common/types';
import { renderSpaHtmlTemplate, spaHtmlContextFromConfig } from './spaHtml';

const baseConfig = {
  info: {
    name: 'Echo Community',
    tagLine: 'A place for echoes',
  },
  theme: {
    icon: '/img/icon.svg',
    light: {
      primaryHex: '#112233',
      logoSmall: '/img/logo-small.png',
    },
    dark: {
      primaryHex: '#112233',
      logoSmall: '/img/logo-small-white.png',
    },
  },
} as CommunityConfig;

const context = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/feeds/local',
  null,
);
assert.equal(context.name, 'Echo Community');
assert.equal(context.description, 'A place for echoes');
assert.equal(context.imageUrl, 'https://echo.example/img/logo-small.png');
assert.equal(context.themeColor, '#112233');
assert.equal(context.path, '/feeds/local');
// App routes never noindex, even though their meta is always null.
assert.equal(context.noindex, false);

// The boot splash follows the community default; anything but dark is light.
const baseThemeFor = (base?: string) =>
  spaHtmlContextFromConfig(
    {
      ...baseConfig,
      theme: { ...baseConfig.theme, base },
    } as CommunityConfig,
    'https://echo.example',
    'https://echo.example/',
    null,
  ).baseTheme;
assert.equal(baseThemeFor('OpenpeepsDark'), 'OpenpeepsDark');
assert.equal(baseThemeFor('OpenpeepsLight'), 'OpenpeepsLight');
assert.equal(baseThemeFor('something-else'), 'OpenpeepsLight');
assert.equal(baseThemeFor(undefined), 'OpenpeepsLight');

const preferenceLogo = spaHtmlContextFromConfig(
  {
    ...baseConfig,
    theme: {
      ...baseConfig.theme,
      light: {
        primaryHex: '#112233',
        logoSmall: 'https://cdn.example/storage/allpeep/1/community-logo.png',
      },
    },
  } as CommunityConfig,
  'https://echo.example',
  'https://echo.example/posts/abc',
  null,
);
assert.equal(
  preferenceLogo.imageUrl,
  'https://cdn.example/storage/allpeep/1/community-logo.png',
);

// Content routes qualify the community name instead of replacing it, so a
// shared post reads as belonging to this community.
const withMeta = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/posts/abc',
  { title: 'On echoes', description: 'A reflection on sound.' },
);
assert.equal(withMeta.name, 'On echoes · Echo Community');
assert.equal(withMeta.description, 'A reflection on sound.');
// No title for the route => unchanged, so the homepage still identifies itself.
const withoutMeta = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/',
  null,
);
assert.equal(withoutMeta.name, 'Echo Community');
assert.equal(withoutMeta.description, 'A place for echoes');
assert.match(withoutMeta.jsonLd, /"WebSite"/);

// Unreadable content route: community name still describes the page and the
// renderer gets the `noindex` signal for its robots meta.
const unreadable = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/posts/abc',
  null,
);
assert.equal(unreadable.name, 'Echo Community');
assert.equal(unreadable.noindex, true);

// A profile path stays a content route for the noindex verdict even where the
// community disables profile indexing — the pinned `indexProfiles: true`.
const disabledProfile = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/@alice',
  null,
);
assert.equal(disabledProfile.noindex, true);

// App routes without content metadata carry no structured data at all.
assert.equal(context.jsonLd, '');

const postContext = spaHtmlContextFromConfig(
  baseConfig,
  'https://echo.example',
  'https://echo.example/posts/abc',
  {
    title: 'On echoes',
    description: 'A reflection on sound.',
    kind: 'post',
    datePublished: '2026-03-04T05:06:07.000Z',
    authorName: '@echoer',
  },
);
assert.match(postContext.jsonLd, /"DiscussionForumPosting"/);
assert.match(postContext.jsonLd, /@echoer/);

const template = `<!doctype html><html><head>
<meta name="theme-color" content="{{themeColor}}" />
<title>{{name}}</title>
<meta name="description" content="{{description}}" />
<meta property="og:site_name" content="{{name}}" />
<meta property="og:title" content="{{name}}" />
<meta property="og:description" content="{{description}}" />
<meta property="og:url" content="{{pageUrl}}" />
{{#imageUrl}}
<meta property="og:image" content="{{imageUrl}}" />
{{/imageUrl}}
<meta name="twitter:title" content="{{name}}" />
{{#noindex}}
<meta name="robots" content="noindex" />
{{/noindex}}
{{#imageUrl}}
<meta name="twitter:image" content="{{imageUrl}}" />
{{/imageUrl}}
{{#jsonLd}}
<script type="application/ld+json">{{{jsonLd}}}</script>
{{/jsonLd}}
</head><body data-theme="{{baseTheme}}" data-path="{{path}}"></body></html>`;

const out = renderSpaHtmlTemplate(template, context);
assert.match(out, /<title>Echo Community<\/title>/);
assert.doesNotMatch(out, /\{\{name\}\}/);
assert.match(out, /property="og:site_name" content="Echo Community"/);
assert.match(out, /property="og:title" content="Echo Community"/);
assert.match(out, /property="og:description" content="A place for echoes"/);
// Mustache escapes `/` as &#x2F; in attributes.
assert.match(
  out,
  /property="og:image" content="https:&#x2F;&#x2F;echo\.example&#x2F;img&#x2F;logo-small\.png"/,
);
assert.match(out, /name="twitter:title" content="Echo Community"/);
assert.match(out, /name="theme-color" content="#112233"/);
assert.match(out, /<body data-theme="OpenpeepsLight"/);
assert.match(out, /data-path="&#x2F;feeds&#x2F;local"/);
// The app route has no metadata: no structured data block at all.
assert.doesNotMatch(out, /application\/ld\+json/);

const postOut = renderSpaHtmlTemplate(template, postContext);
assert.match(postOut, /<script type="application\/ld\+json">/);
assert.match(postOut, /"DiscussionForumPosting"/);

const escaped = renderSpaHtmlTemplate(
  '<html><head><title>{{name}}</title><meta content="{{description}}" /></head></html>',
  {
    name: 'A <B> & "C"',
    description: 'x < y',
    imageUrl: '',
    pageUrl: 'https://example.com/',
    themeColor: '#000',
    baseTheme: 'OpenpeepsLight',
    path: '/',
    jsonLd: '',
    noindex: false,
  },
);
assert.match(escaped, /content="x &lt; y"/);
assert.match(escaped, /<title>A &lt;B&gt; &amp; &quot;C&quot;<\/title>/);

const noImage = renderSpaHtmlTemplate(template, {
  ...context,
  imageUrl: '',
});
assert.doesNotMatch(noImage, /og:image/);

// The noindex meta only renders for an unreadable content route; the app
// route never gets one even on the shared template.
assert.doesNotMatch(out, /name="robots"/);
const noindexOut = renderSpaHtmlTemplate(template, unreadable);
assert.match(noindexOut, /<meta name="robots" content="noindex" \/>/);

console.log('spaHtml.test.ts: ok');
