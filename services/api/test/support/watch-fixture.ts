// The « Radar emploi & Trigenys » report of 2026-11-28, as the external agent
// sends it. Anonymised: no e-mail address, mailbox links point to fake ids.

export const radarReport = () => ({
  source: "radar-emploi-trigenys",
  reportDate: "2026-11-28",
  title: "Radar emploi & Trigenys",
  periodStart: "2026-11-27",
  periodEnd: "2026-11-28",
  summary: "Veille quotidienne : emplois, missions, financements, marchés publics, partenariats et suivi Gmail.",
  counters: [
    { label: "Offres remote validées", value: 0 },
    { label: "Contacts commerciaux", value: 1 },
    { label: "Pistes business à qualifier", value: 3 },
    { label: "E-mails de candidature", value: 0 },
  ],
  sections: [
    {
      title: "Emplois Jennifer",
      items: [
        {
          kind: "job",
          title: "Data analyst (remote)",
          status: "à vérifier",
          links: [{ label: "Alerte Gmail", url: "https://mail.google.com/mail/u/0/#inbox/anon-job-1" }],
        },
        {
          kind: "job",
          title: "Chargée d'études marketing",
          status: "non retenu",
          notes: "Présentiel uniquement.",
          links: [{ label: "Alerte Gmail", url: "https://mail.google.com/mail/u/0/#inbox/anon-job-2" }],
        },
      ],
    },
    {
      title: "Missions et prospects Trigenys",
      items: [
        {
          kind: "prospect",
          title: "Mission de formation data",
          organization: "EMUC",
          amount: { value: 4000000, currency: "XAF" },
          dueOn: "2026-12-18",
          status: "contact envoyé",
        },
      ],
    },
    {
      title: "Financements",
      items: [
        { kind: "funding", title: "Madica pre-seed", amount: { value: 200000, currency: "USD", qualifier: "jusqu'à" } },
        { kind: "funding", title: "Founder Institute", location: "Yaoundé" },
        { kind: "event", title: "Science HackDay", location: "Douala", startsOn: "2026-12-02", endsOn: "2026-12-04" },
      ],
    },
    { title: "Marchés publics", items: [] },
    { title: "Partenariats et crédits cloud", items: [{ kind: "partnership", title: "Programme de crédits cloud pour startups", status: "à vérifier" }] },
    { title: "Suivi Gmail", items: [{ kind: "email_followup", title: "Relance EMUC sans réponse", status: "à relancer" }] },
  ],
  actions: [
    { title: "Relancer EMUC avant le 18/12", dueOn: "2026-12-18" },
    { title: "Candidater au pre-seed Madica" },
    { title: "S'inscrire au Science HackDay de Douala", dueOn: "2026-12-01" },
  ],
});
