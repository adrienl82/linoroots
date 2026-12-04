// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { exportGedcom } from '../gedcom/export'
import { gedcomToRecords } from '../gedcom/import'
import { grampsToRecords, gunzipIfNeeded, isGrampsXml } from '../gramps'
import { demoIndex } from './fixtures'

const GRAMPS = `<?xml version="1.0" encoding="UTF-8"?>
<database xmlns="http://gramps-project.org/xml/1.7.1/">
  <header><created date="2026-11-28" version="5.2.3"/></header>
  <events>
    <event handle="_e1" id="E0001"><type>Birth</type><dateval val="1850-03-12"/><place hlink="_p1"/><citationref hlink="_c1"/></event>
    <event handle="_e2" id="E0002"><type>Death</type><dateval val="1920" type="about"/><place hlink="_p1"/></event>
    <event handle="_e3" id="E0003"><type>Marriage</type><daterange start="1875" stop="1876"/></event>
    <event handle="_e4" id="E0004"><type>Occupation</type><description>Tisserand</description></event>
    <event handle="_e5" id="E0005"><type>Birth</type><dateval val="1852-00-00" quality="estimated"/></event>
    <event handle="_e6" id="E0006"><type>Première communion</type><dateval val="1862-05"/></event>
  </events>
  <people>
    <person handle="_i1" id="I0001">
      <gender>M</gender>
      <name type="Birth Name"><first>Jean Baptiste</first><surname>Durand</surname><nick>Jeannot</nick></name>
      <eventref hlink="_e1" role="Primary"/><eventref hlink="_e2" role="Primary"/><eventref hlink="_e4" role="Primary"/><eventref hlink="_e6" role="Primary"/>
      <parentin hlink="_f1"/>
      <noteref hlink="_n1"/>
    </person>
    <person handle="_i2" id="I0002">
      <gender>F</gender>
      <name type="Birth Name"><first>Marie</first><surname>Martin</surname></name>
      <name alt="1" type="Married Name"><first>Marie</first><surname>Durand</surname></name>
      <eventref hlink="_e5" role="Primary"/>
      <parentin hlink="_f1"/>
    </person>
    <person handle="_i3" id="I0003"><gender>F</gender><name type="Birth Name"><first>Louise</first><surname>Durand</surname></name><childof hlink="_f1"/></person>
  </people>
  <families>
    <family handle="_f1" id="F0001"><rel type="Married"/><father hlink="_i1"/><mother hlink="_i2"/><eventref hlink="_e3" role="Family"/><childref hlink="_i3"/></family>
  </families>
  <citations>
    <citation handle="_c1" id="C0001"><page>Acte n° 12</page><confidence>4</confidence><sourceref hlink="_s1"/></citation>
  </citations>
  <sources>
    <source handle="_s1" id="S0001"><stitle>État civil de Lyon</stitle><sauthor>Mairie de Lyon</sauthor><reporef hlink="_r1"/></source>
  </sources>
  <places>
    <placeobj handle="_p1" id="P0001" type="City"><pname value="Lyon"/><coord long="4.8357" lat="45.764"/><placeref hlink="_p2"/></placeobj>
    <placeobj handle="_p2" id="P0002" type="Country"><pname value="France"/></placeobj>
  </places>
  <repositories><repository handle="_r1" id="R0001"><rname>Archives municipales</rname></repository></repositories>
  <notes><note handle="_n1" id="N0001" type="Person Note"><text>Tisserand à la Croix-Rousse.</text></note></notes>
</database>`

describe('import Gramps', () => {
  it('lit personnes, unions, événements, lieux hiérarchiques, sources et notes', () => {
    expect(isGrampsXml(GRAMPS)).toBe(true)
    const { records, report } = grampsToRecords(GRAMPS, 't')
    expect(report.counts).toMatchObject({ persons: 3, families: 1, sources: 1, citations: 1 })
    const jean = records.persons.find((p) => p.givenNames === 'Jean Baptiste')!
    expect(jean).toMatchObject({ surname: 'Durand', sex: 'M', nickname: 'Jeannot', deceased: true, notes: 'Tisserand à la Croix-Rousse.' })
    expect(records.persons.find((p) => p.givenNames === 'Marie')!.marriedName).toBe('Durand')
    const ev = (owner: string, type: string) => records.events.find((e) => e.ownerId === owner && e.type === type)
    expect(ev(jean.id, 'BIRT')?.date).toBe('12 MAR 1850')
    expect(ev(jean.id, 'DEAT')?.date).toBe('ABT 1920')
    expect(ev(jean.id, 'OCCU')?.description).toBe('Tisserand')
    expect(ev(jean.id, 'EVEN')).toMatchObject({ customType: 'Première communion', date: 'MAY 1862' })
    const fam = records.families[0]
    expect(fam.relType).toBe('married')
    expect(ev(fam.id, 'MARR')?.date).toBe('BET 1875 AND 1876')
    expect(records.events.find((e) => e.type === 'BIRT' && e.ownerId !== jean.id)?.date).toBe('EST 1852')
    expect(records.places).toHaveLength(1)
    expect(records.places[0]).toMatchObject({ name: 'Lyon, France', lat: 45.764, lng: 4.8357 })
    expect(records.sources[0]).toMatchObject({ title: 'État civil de Lyon', repository: 'Archives municipales' })
    expect(records.citations[0]).toMatchObject({ page: 'Acte n° 12', quality: 3, targetType: 'event' })
  })

  it('décompresse un fichier .gramps (gzip)', async () => {
    const gz = await new Response(new Blob([GRAMPS]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
    expect(await gunzipIfNeeded(gz)).toBe(GRAMPS)
  })
})

describe('GEDCOM 7', () => {
  it('exporte en 7.0 sans CONC et se relit à l’identique', () => {
    const { records, idx } = demoIndex()
    records.persons[0].notes = 'y'.repeat(400)
    const out = exportGedcom({ tree: idx.data.tree, ...records }, { gedcomVersion: '7.0' })
    expect(out).toContain('2 VERS 7.0')
    expect(out).not.toContain('CHAR UTF-8')
    expect(out).not.toContain(' CONC ')
    const back = gedcomToRecords(out, 't2')
    expect(back.report.gedcomVersion).toBe('7.0')
    expect(back.records.persons).toHaveLength(records.persons.length)
    expect(back.records.persons[0].notes).toBe('y'.repeat(400))
  })

  it('lit les notes partagées (SNOTE), UID et sexe X', () => {
    const ged = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @N1@ SNOTE Note partagée', '0 @I1@ INDI', '1 NAME Alex /Roy/', '1 SEX X', '1 UID 1f2d0e3c-1111-4aaa-8bbb-123456789abc', '1 SNOTE @N1@', '0 TRLR'].join('\n')
    const { records } = gedcomToRecords(ged, 't')
    expect(records.persons[0]).toMatchObject({ sex: 'U', notes: 'Note partagée', externalId: '1f2d0e3c-1111-4aaa-8bbb-123456789abc' })
  })
})
