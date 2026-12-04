import type { ID } from '../db/types'
import { importGedcomFile } from './io'

const P = {
  lyon: ['Lyon, Rhône, France', 'N45.764', 'E4.8357'],
  vienne: ['Vienne, Isère, France', 'N45.525', 'E4.874'],
  grenoble: ['Grenoble, Isère, France', 'N45.1885', 'E5.7245'],
  marseille: ['Marseille, Bouches-du-Rhône, France', 'N43.2965', 'E5.3698'],
  verdun: ['Verdun, Meuse, France', 'N49.1598', 'E5.3844'],
  aix: ['Aix-en-Provence, Bouches-du-Rhône, France', 'N43.5297', 'E5.4474'],
  paris: ['Paris, France', 'N48.8566', 'E2.3522'],
} as const

const ev = (tag: string, date?: string, place?: keyof typeof P, extra: string[] = []) => {
  const l = [`1 ${tag}`]
  if (date) l.push(`2 DATE ${date}`)
  if (place) l.push(`2 PLAC ${P[place][0]}`, '3 MAP', `4 LATI ${P[place][1]}`, `4 LONG ${P[place][2]}`)
  return [...l, ...extra]
}

const indi = (id: string, given: string, surname: string, sex: 'M' | 'F', ...events: string[][]) =>
  [`0 @${id}@ INDI`, `1 NAME ${given} /${surname}/`, `2 GIVN ${given}`, `2 SURN ${surname}`, `1 SEX ${sex}`, ...events.flat()]

const fam = (id: string, husb: string, wife: string, children: string[], ...events: string[][]) =>
  [`0 @${id}@ FAM`, `1 HUSB @${husb}@`, `1 WIFE @${wife}@`, ...children.map((c) => `1 CHIL @${c}@`), ...events.flat()]

/** Famille entièrement fictive, pour découvrir l'application */
const DEMO_GEDCOM = [
  '0 HEAD', '1 SOUR LINOROOTS-DEMO', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
  ...indi('I1', 'Michel', 'Lemoine', 'M', ev('BIRT', '14 FEB 1952', 'marseille'), ['1 OCCU Ingénieur', '2 DATE FROM 1975 TO 2012']),
  ...indi('I2', 'Sylvie', 'Duval', 'F', ev('BIRT', '2 SEP 1956', 'paris')),
  ...indi('I3', 'Julien', 'Lemoine', 'M', ev('BIRT', '21 MAY 1984', 'paris')),
  ...indi('I4', 'Claire', 'Lemoine', 'F', ev('BIRT', '9 OCT 1987', 'paris')),
  ...indi('I5', 'Catherine', 'Lemoine', 'F', ev('BIRT', '30 JUN 1955', 'marseille')),
  ...indi('I6', 'Robert', 'Lemoine', 'M', ev('BIRT', '11 JAN 1923', 'marseille'), ev('DEAT', '7 NOV 2004', 'marseille'), ['1 OCCU Boulanger']),
  ...indi('I7', 'Odette', 'Martin', 'F', ev('BIRT', 'ABT 1927', 'aix'), ev('DEAT', '2011', 'marseille')),
  ...indi('I8', 'Simone', 'Lemoine', 'F', ev('BIRT', '3 APR 1926', 'marseille'), ev('DEAT', '18 DEC 2019', 'aix')),
  ...indi('I9', 'André', 'Fabre', 'M', ev('BIRT', '1924', 'aix'), ev('DEAT', '1999', 'aix')),
  ...indi('I10', 'Philippe', 'Fabre', 'M', ev('BIRT', '1950', 'aix')),
  ...indi('I11', 'Henri', 'Lemoine', 'M', ev('BIRT', '4 JUN 1895', 'lyon', ['2 SOUR @S1@', '3 PAGE Naissances 1895, acte n° 1204', '3 QUAY 3']), ev('DEAT', '1962', 'marseille'), ['1 OCCU Cheminot'], ['1 NOTE Installé à Marseille après la guerre, employé aux chemins de fer PLM.']),
  ...indi('I12', 'Madeleine', 'Bernard', 'F', ev('BIRT', '1898', 'grenoble'), ev('DEAT', '1985', 'marseille')),
  ...indi('I13', 'Jeanne', 'Lemoine', 'F', ev('BIRT', '1897', 'lyon'), ev('DEAT', '1899', 'lyon')),
  ...indi('I14', 'Paul', 'Lemoine', 'M', ev('BIRT', '17 AUG 1900', 'lyon'), ev('DEAT', '2 JUN 1918', 'verdun'), ev('MILI', 'FROM 1917 TO 1918', undefined, ['2 SOUR @S2@'])),
  ...indi('I15', 'Auguste', 'Lemoine', 'M', ev('BIRT', '12 MAR 1868', 'lyon', ['2 SOUR @S1@', '3 PAGE Naissances 1868, acte n° 377']), ev('DEAT', '1941', 'lyon'), ['1 OCCU Canut (tisseur de soie)']),
  ...indi('I16', 'Marie', 'Perrin', 'F', ev('BIRT', 'ABT 1871', 'vienne'), ev('DEAT', '3 JAN 1950', 'lyon')),
  ...indi('I17', 'Joseph', 'Bernard', 'M', ev('BIRT', '1870', 'grenoble'), ev('DEAT', '1935', 'grenoble')),
  ...indi('I18', 'Louise', 'Garnier', 'F', ev('BIRT', '1874', 'grenoble'), ev('DEAT', '1958', 'grenoble')),
  ...indi('I19', 'Germaine', 'Bernard', 'F', ev('BIRT', '1902', 'grenoble'), ev('DEAT', '1990', 'grenoble')),
  // incohérence volontaire : né après son enfant (à corriger avec l'outil de cohérence)
  ...indi('I20', 'Lucien', 'Roux', 'M', ev('BIRT', '1935', 'grenoble')),
  ...indi('I21', 'Claude', 'Roux', 'M', ev('BIRT', '1930', 'grenoble')),
  // doublon volontaire d'Auguste (orthographe différente)
  ...indi('I22', 'Auguste', 'Lemoyne', 'M', ev('BIRT', '1868', 'lyon'), ev('DEAT', '1941')),
  ...fam('F1', 'I1', 'I2', ['I3', 'I4'], ev('MARR', '16 JUN 1981', 'paris')),
  ...fam('F2', 'I6', 'I7', ['I1', 'I5'], ev('MARR', '1950', 'marseille')),
  ...fam('F3', 'I9', 'I8', ['I10'], ev('MARR', '1948', 'aix')),
  ...fam('F4', 'I11', 'I12', ['I6', 'I8'], ev('MARR', '22 OCT 1921', 'grenoble')),
  ...fam('F5', 'I15', 'I16', ['I13', 'I11', 'I14'], ev('MARR', '1892', 'lyon')),
  ...fam('F6', 'I17', 'I18', ['I12', 'I19'], ev('MARR', '1896', 'grenoble')),
  ...fam('F7', 'I20', 'I19', ['I21']),
  '0 @S1@ SOUR', "1 TITL Registres d'état civil de Lyon", '1 REPO @R1@',
  '0 @S2@ SOUR', '1 TITL Fiche matricule militaire de Paul Lemoine', '1 AUTH Archives départementales du Rhône',
  '0 @R1@ REPO', '1 NAME Archives municipales de Lyon',
  '0 TRLR',
].join('\n')

export async function createDemoTree(): Promise<ID> {
  const file = new File([DEMO_GEDCOM], 'Famille Lemoine (démo).ged', { type: 'text/plain' })
  const { treeId } = await importGedcomFile(file, {})
  return treeId
}

export { DEMO_GEDCOM }
