/**
 * Repères historiques affichés dans la chronologie d'une fiche, pour situer la vie des ancêtres.
 * Sélection volontairement courte, centrée sur la France et les grands événements mondiaux.
 */
export interface HistoricalEvent {
  from: number
  to?: number
  label: string
}

export const HISTORY: HistoricalEvent[] = [
  { from: 1610, label: 'Assassinat d’Henri IV, début du règne de Louis XIII' },
  { from: 1643, to: 1715, label: 'Règne de Louis XIV' },
  { from: 1667, label: 'Ordonnance de Saint-Germain-en-Laye : registres paroissiaux en double exemplaire' },
  { from: 1685, label: 'Révocation de l’édit de Nantes : exil de nombreux protestants' },
  { from: 1693, to: 1694, label: 'Grande famine en France (environ 1,3 million de morts)' },
  { from: 1709, label: '« Grand Hiver » : gel exceptionnel et famine' },
  { from: 1715, to: 1774, label: 'Règne de Louis XV' },
  { from: 1756, to: 1763, label: 'Guerre de Sept Ans' },
  { from: 1774, to: 1792, label: 'Règne de Louis XVI' },
  { from: 1789, label: 'Révolution française, prise de la Bastille' },
  { from: 1792, label: 'Proclamation de la République ; l’état civil passe des paroisses aux communes' },
  { from: 1793, to: 1806, label: 'Calendrier républicain en usage' },
  { from: 1793, to: 1796, label: 'Guerres de Vendée' },
  { from: 1804, label: 'Napoléon Ier empereur ; Code civil' },
  { from: 1812, label: 'Campagne de Russie' },
  { from: 1815, label: 'Waterloo ; Restauration de la monarchie' },
  { from: 1830, label: 'Révolution de Juillet ; début de la conquête de l’Algérie' },
  { from: 1832, label: 'Épidémie de choléra en Europe' },
  { from: 1846, to: 1849, label: 'Grande famine en Irlande ; crise agricole en Europe' },
  { from: 1848, label: 'Révolution de 1848 ; Deuxième République, suffrage universel masculin, abolition de l’esclavage' },
  { from: 1852, to: 1870, label: 'Second Empire (Napoléon III)' },
  { from: 1860, label: 'Rattachement de la Savoie et de Nice à la France' },
  { from: 1863, to: 1890, label: 'Crise du phylloxéra dans les vignobles' },
  { from: 1870, to: 1871, label: 'Guerre franco-prussienne ; Commune de Paris ; Alsace-Moselle annexée' },
  { from: 1882, label: 'École primaire gratuite, laïque et obligatoire (lois Ferry)' },
  { from: 1905, label: 'Loi de séparation des Églises et de l’État' },
  { from: 1914, to: 1918, label: 'Première Guerre mondiale' },
  { from: 1918, to: 1919, label: 'Grippe espagnole' },
  { from: 1929, label: 'Krach boursier, début de la Grande Dépression' },
  { from: 1936, label: 'Front populaire : congés payés, semaine de 40 heures' },
  { from: 1939, to: 1945, label: 'Seconde Guerre mondiale' },
  { from: 1940, to: 1944, label: 'Occupation allemande de la France' },
  { from: 1944, label: 'Libération ; droit de vote des femmes en France' },
  { from: 1946, to: 1954, label: 'Guerre d’Indochine' },
  { from: 1954, to: 1962, label: 'Guerre d’Algérie' },
  { from: 1958, label: 'Ve République' },
  { from: 1968, label: 'Mai 68' },
  { from: 1969, label: 'Premiers pas sur la Lune' },
  { from: 1981, label: 'Abolition de la peine de mort en France' },
  { from: 1989, label: 'Chute du mur de Berlin' },
  { from: 2002, label: 'Passage à l’euro' },
  { from: 2020, to: 2022, label: 'Pandémie de Covid-19' },
]

/** Repères qui tombent pendant la vie [from, to] d'une personne */
export function historyDuring(from: number, to: number): HistoricalEvent[] {
  return HISTORY.filter((h) => h.from <= to && (h.to ?? h.from) >= from)
}
