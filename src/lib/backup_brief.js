// The brief for a day when the AI could not write one: the best notes as they
// are, clearly marked. The next run replaces it.
export function buildBackupBrief (cards) {
  const best = [...cards].sort((a, b) => b.relevance.score - a.relevance.score)
  return {
    fallback: true,
    main_stories: best.slice(0, 6).map(card => ({
      headline: `${card.video.title} (${card.video.source})`,
      what_happened: (card.summary || []).slice(0, 2).join(' '),
      why_it_matters: card.investor_view?.signal_vs_noise
    })),
    winners_losers: best.flatMap(card => card.companies || []).slice(0, 5)
      .map(company => ({ name: company.name, direction: company.direction, reason: company.why }))
  }
}
