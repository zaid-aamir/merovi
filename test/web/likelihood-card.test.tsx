import { render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import type { Estimate } from '../../src/engine/estimate';
import { claimLine, LikelihoodCard, RING_ACCENT_AT, RING_TICKS } from '../../src/web/report/likelihood-card';
import { likelihoodCard, renderReady, reportReady, sampleReport } from './helpers';

/** The sample report's estimate: confirmed AI use. */
function sampleEstimate(): Estimate {
  return structuredClone(sampleReport().estimate);
}

/** A repo without any signature: the number comes from patterns. */
function patternEstimate(percent: number): Estimate {
  return {
    ...sampleEstimate(),
    percent,
    chance: percent / 100,
    basis: 'patterns',
    confirmed: null,
    reasons: [
      { id: 'bulletBodies', text: "Commit messages read like an AI agent's: 50% have bullet-point bodies", direction: 'up', effect: 0.8 },
      { id: 'hourSpread', text: 'Authors keep to regular hours', direction: 'down', effect: -0.4 },
    ],
  };
}

describe('likelihood card', () => {
  it('shows one number: "AI likelihood: X%"', () => {
    render(<LikelihoodCard estimate={patternEstimate(55)} />);
    const card = screen.getByRole('region', { name: 'AI likelihood: 55%' });
    expect(within(card).getByRole('heading', { level: 2, name: 'AI likelihood: 55%' })).toBeInTheDocument();
    expect(card).toHaveTextContent('No AI signature found. Patterns suggest a 55% chance it was built with heavy AI help.');
    expect(card.querySelector('.likelihood__figure')).toHaveTextContent('55%');
  });

  it('has no verdict labels, AI-share range or "X% of the code" figure', () => {
    const { container } = render(<LikelihoodCard estimate={patternEstimate(72)} />);
    const text = container.textContent ?? '';
    for (const phrase of [/likely ai-built/i, /partly ai-built/i, /no clear signs/i, /can.t tell/i, /of the code is/i, /AI share/i]) {
      expect(text).not.toMatch(phrase);
    }
  });

  it('confirmed: says what was found, and how much on its own line', () => {
    const { container } = render(<LikelihoodCard estimate={sampleEstimate()} />);
    const card = screen.getByRole('region', { name: 'AI likelihood: 99%' });
    expect(card).toHaveTextContent('AI use confirmed: AI signatures on 3 commits and 2 pull requests (Claude, Codex, Cursor, Devin).');
    expect(card).toHaveTextContent('How much: 3 of 6 commits and 2 of 3 merged pull requests have an AI signature.');
    expect(card).toHaveTextContent('The 99% is about whether AI was used, not how much of the code it wrote.');
    // The proof settles it: no list of patterns beside it, and no "no signature" wording.
    expect(screen.queryByRole('heading', { name: 'What moved it' })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/No AI signature|chance it was built/);
  });

  it('no signature: never says "confirmed", and lists "What moved it" with each reason marked up or down', () => {
    const { container } = render(<LikelihoodCard estimate={patternEstimate(40)} />);
    expect(container.textContent).not.toMatch(/confirmed|How much/i);
    expect(screen.getByRole('heading', { level: 3, name: 'What moved it' })).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Points to AI: Commit messages read like an AI agent's");
    expect(items[1]).toHaveTextContent('Points to human work: Authors keep to regular hours');
    expect(items[0]).toHaveClass('reason--up');
    expect(items[1]).toHaveClass('reason--down');
  });

  it('says "an" before 8, 11, 18 and 80 to 89', () => {
    for (const [percent, words] of [[8, 'an 8%'], [11, 'an 11%'], [18, 'an 18%'], [80, 'an 80%'], [1, 'a 1%'], [69, 'a 69%']] as const) {
      expect(claimLine(patternEstimate(percent))).toContain(`Patterns suggest ${words} chance`);
    }
  });

  it('shows thin data as one short line, not a verdict', () => {
    const thin = 'Too little history to judge well: only 12 commits to read.';
    render(<LikelihoodCard estimate={{ ...patternEstimate(40), thin }} />);
    expect(screen.getByText(thin)).toHaveClass('likelihood__thin');
    expect(screen.getByRole('heading', { level: 2, name: 'AI likelihood: 40%' })).toBeInTheDocument();
  });

  it('fills the ring to the likelihood and turns blush from the 50% point', () => {
    const { container } = render(<LikelihoodCard estimate={patternEstimate(50)} />);
    expect(container.querySelectorAll('.likelihood__tick')).toHaveLength(RING_TICKS);
    expect(container.querySelectorAll('.likelihood__tick--on')).toHaveLength(RING_TICKS / 2);
    expect(container.querySelector('.likelihood')).toHaveClass('likelihood--high');
    const low = render(<LikelihoodCard estimate={patternEstimate(RING_ACCENT_AT - 1)} />);
    expect(low.container.querySelector('.likelihood')).not.toHaveClass('likelihood--high');
  });
});

describe('report page order', () => {
  it('leads with the likelihood, then the proof, then the tabs', async () => {
    renderReady();
    await reportReady();
    const card = likelihoodCard();
    const proof = screen.getByRole('region', { name: 'Proof we found' });
    const tabs = screen.getByRole('tablist');
    expect(card.compareDocumentPosition(proof) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(proof.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(proof).getByRole('region', { name: 'Declared AI use' })).toBeInTheDocument();
  });

  it('carries no disclaimer boxes or repeated caveats', async () => {
    const { container } = renderReady();
    await reportReady();
    const text = container.textContent ?? '';
    for (const phrase of [/can.t detect/i, /invisible/i, /may be higher/i, /not proof/i, /estimate, not/i, /not counted/i, /at least/i]) {
      expect(text).not.toMatch(phrase);
    }
  });
});
