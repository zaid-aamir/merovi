import { useState } from 'preact/hooks';
import { MODEL } from '../../engine/model';
import { reportPath } from '../../engine/repo';
import { ACCURACY_HREF } from '../report/likelihood-card';
import { EXAMPLE_REPOS } from '../site';
import { stagger } from '../ui/motion';
import { loadSettings, saveSettings, type ScanSettings } from '../scan-settings';
import { RepoSearch } from '../ui/repo-search';
import { ScanSettingsControl } from '../ui/scan-settings';
import { HomeHero } from './home-hero';

// Tests and older code import the message from this page.
export { INVALID_INPUT_MESSAGE } from '../ui/repo-search';

/** "How it works": three commits on one line, each above a plain card. No controls inside. */
const STEPS = [
  {
    title: 'Paste a repo',
    text: "Any public GitHub repo works. Type owner/name or paste the full link. You don't need an account.",
  },
  {
    title: 'We read the history',
    text: 'Merovi looks for AI signatures and declarations in up to 500 commits and 200 merged pull requests, and measures their patterns: timing, sizes and message style.',
  },
  {
    title: 'See if AI was used, with proof',
    text: 'One signature is enough: AI use confirmed, each one linked to GitHub. None found? You get what the patterns suggest instead.',
  },
] as const;

/**
 * Home page: the headline, one search box, example repos, the branch drawing and "How it works".
 * The pieces rise in one after another on load (class "rise" with a stagger index).
 */
/** Share of AI-heavy test repos the patterns alone caught (50% or more, signatures hidden), as a whole percent. */
const caught = MODEL.heldOut ? Math.round(MODEL.heldOut.aiCaught * 100) : null;

/** The home page's "Scan settings": remembered on this device; the report page reads them. */
function HomeSettings() {
  const [settings, setSettings] = useState<ScanSettings>(() => loadSettings());
  return (
    <ScanSettingsControl
      value={settings}
      idBase="home-settings"
      onChange={(s) => {
        setSettings(s);
        saveSettings(s);
      }}
    />
  );
}

export function HomePage() {
  return (
    <section class="home">
      <div class="hero wrap">
        <div class="hero__copy">
          <h1 class="hero__title rise" style={stagger(0)}>
            Was AI used to build this repo?
          </h1>
          <p class="hero__lead lead rise" style={stagger(1)}>
            Merovi checks whether a team&apos;s AI disclosure matches its history. Proof you can click, not a guess. Paste
            a public GitHub repo to start.
          </p>

          <div class="hero__search rise" style={stagger(2)}>
            <RepoSearch variant="hero" />
            <HomeSettings />
          </div>

          {/* Plain links to example reports. */}
          <p class="examples rise" style={stagger(3)}>
            <span class="examples__label">Or try one</span>
            {EXAMPLE_REPOS.map((repo) => {
              const [owner = '', name = ''] = repo.split('/');
              return (
                <a key={repo} class="chip" href={reportPath({ owner, name })}>
                  <span class="chip__owner">{owner}/</span>
                  {name}
                </a>
              );
            })}
          </p>
        </div>

        <HomeHero />
      </div>

      <div class="steps wrap">
        <h2 id="how-it-works" class="steps__title rise" style={stagger(4)}>
          How it works
        </h2>
        <ol class="steps__list">
          {STEPS.map((step, i) => (
            <li key={step.title} class="steps__step rise" style={stagger(5 + i)}>
              <span class="steps__num" aria-hidden="true">
                {i + 1}
              </span>
              <div class="steps__card">
                <h3>{step.title}</h3>
                <p class="steps__text">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p class="steps__limit rise" style={stagger(5 + STEPS.length)}>
          {caught !== null && (
            <>
              <a href={ACCURACY_HREF}>Patterns alone caught {caught}% of AI-heavy test repos</a>
              <span aria-hidden="true"> · </span>
            </>
          )}
          <a href="/about">More about how Merovi works</a>
        </p>
      </div>
    </section>
  );
}
