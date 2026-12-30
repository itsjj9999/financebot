const LOWEST_USEFUL_SCORE = 40

export function isMarketRelevant (card) {
  return card?.relevance?.include === true && card.relevance.score >= LOWEST_USEFUL_SCORE
}
