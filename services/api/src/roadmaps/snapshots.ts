// Server-only, versioned snapshot; no live GitHub reads or private data in web assets.
import type { RoadmapSnapshot } from "./contract.ts";
export const roadmaps: RoadmapSnapshot[] = [
  {
    "id": "schoolos",
    "title": "SchoolOS",
    "asOf": "2026-12-02",
    "sourceCommit": "a92031f6e90d3c9666c657870ac5dba38b4df630",
    "sourceUrl": "https://github.com/EagleFox31/CamerSchool/blob/a92031f6e90d3c9666c657870ac5dba38b4df630/docs/product/ROADMAP_V1.md",
    "currentPhase": "03",
    "nextPhase": "04",
    "note": "Instantané de conception, pas un état temps réel. 79 tables candidates, 13 migrations non exécutées. POC-00 bloqué ; POC-01 à 06 non validés. Diagrammes globaux à actualiser après l'ajout de cash_movement. Les 12 phases constituent la décomposition technique, distincte des 8 epics officiels. Lancement conjoint avec Virtual Learn en septembre 2027 conditionnel.",
    "phases": [
      {
        "id": "01",
        "title": "Product Engineering",
        "tasks": [
          {
            "id": "01-01",
            "title": "Étude du marché et cadrage fonctionnel",
            "status": "partial"
          },
          {
            "id": "01-02",
            "title": "Définition du MVP",
            "status": "prepared"
          },
          {
            "id": "01-03",
            "title": "Domain-Driven Design (DDD)",
            "status": "prepared"
          },
          {
            "id": "01-04",
            "title": "Event Storming et Context Mapping",
            "status": "prepared"
          },
          {
            "id": "01-05",
            "title": "Architecture des groupes scolaires",
            "status": "prepared"
          },
          {
            "id": "01-06",
            "title": "Architecture Decision Records (ADR)",
            "status": "prepared"
          }
        ]
      },
      {
        "id": "02",
        "title": "Architecture & Security Engineering",
        "tasks": [
          {
            "id": "02-01",
            "title": "Choix de la stack technique",
            "status": "prepared"
          },
          {
            "id": "02-02",
            "title": "Architecture multi-tenant",
            "status": "prepared"
          },
          {
            "id": "02-03",
            "title": "Audit des services partagés Trigenys",
            "status": "prepared"
          },
          {
            "id": "02-04",
            "title": "Threat Modeling",
            "status": "prepared"
          },
          {
            "id": "02-05",
            "title": "OWASP ASVS niveau 2",
            "status": "partial"
          },
          {
            "id": "02-06",
            "title": "DevSecOps et intégration AppFactory",
            "status": "partial"
          },
          {
            "id": "02-07",
            "title": "Validation technique de la stack",
            "status": "planned"
          }
        ]
      },
      {
        "id": "03",
        "title": "Database Engineering",
        "tasks": [
          {
            "id": "03-01",
            "title": "MCD global",
            "status": "partial"
          },
          {
            "id": "03-02",
            "title": "MLD global",
            "status": "partial"
          },
          {
            "id": "03-03",
            "title": "Modèle physique — 79 tables candidates",
            "status": "prepared"
          },
          {
            "id": "03-04",
            "title": "Dictionnaire des données",
            "status": "partial"
          },
          {
            "id": "03-05",
            "title": "Contraintes et clés étrangères",
            "status": "prepared"
          },
          {
            "id": "03-06",
            "title": "Triggers et fonctions PostgreSQL",
            "status": "prepared"
          },
          {
            "id": "03-07",
            "title": "Vues, CTE et fonctions fenêtres",
            "status": "prepared"
          },
          {
            "id": "03-08",
            "title": "Indexation et optimisation SQL",
            "status": "partial"
          },
          {
            "id": "03-09",
            "title": "Row-Level Security (RLS)",
            "status": "partial"
          },
          {
            "id": "03-10",
            "title": "Business Integrity Engineering",
            "status": "partial"
          },
          {
            "id": "03-11",
            "title": "Transaction Engineering",
            "status": "partial"
          },
          {
            "id": "03-12",
            "title": "Transactional Inbox / Outbox",
            "status": "partial"
          },
          {
            "id": "03-13",
            "title": "Tests de concurrence et benchmarks",
            "status": "planned"
          }
        ]
      },
      {
        "id": "04",
        "title": "Storage Engineering",
        "tasks": [
          {
            "id": "04-01",
            "title": "Architecture du stockage",
            "status": "planned"
          },
          {
            "id": "04-02",
            "title": "Intégration Trigenys Storage",
            "status": "planned"
          },
          {
            "id": "04-03",
            "title": "Stockage privé des documents",
            "status": "planned"
          },
          {
            "id": "04-04",
            "title": "Gestion des fichiers et métadonnées",
            "status": "planned"
          },
          {
            "id": "04-05",
            "title": "Content-Addressable Storage et déduplication si nécessaire",
            "status": "planned"
          },
          {
            "id": "04-06",
            "title": "Gestion des quotas",
            "status": "planned"
          },
          {
            "id": "04-07",
            "title": "Cache Management",
            "status": "planned"
          },
          {
            "id": "04-08",
            "title": "Gestion du cycle de vie des fichiers",
            "status": "planned"
          },
          {
            "id": "04-09",
            "title": "Garbage Collection",
            "status": "planned"
          },
          {
            "id": "04-10",
            "title": "Rétention et archivage",
            "status": "planned"
          }
        ]
      },
      {
        "id": "05",
        "title": "Database Operations",
        "tasks": [
          {
            "id": "05-01",
            "title": "Stratégie de migrations versionnées",
            "status": "planned"
          },
          {
            "id": "05-02",
            "title": "Connection Pooling",
            "status": "planned"
          },
          {
            "id": "05-03",
            "title": "Sauvegardes automatiques",
            "status": "planned"
          },
          {
            "id": "05-04",
            "title": "Point-in-Time Recovery (PITR)",
            "status": "planned"
          },
          {
            "id": "05-05",
            "title": "Restauration par tenant",
            "status": "planned"
          },
          {
            "id": "05-06",
            "title": "Disaster Recovery",
            "status": "planned"
          },
          {
            "id": "05-07",
            "title": "Monitoring PostgreSQL",
            "status": "planned"
          },
          {
            "id": "05-08",
            "title": "Tests de charge et capacité",
            "status": "planned"
          }
        ]
      },
      {
        "id": "06",
        "title": "Backend Engineering",
        "tasks": [
          {
            "id": "06-01",
            "title": "Architecture du monolithe modulaire",
            "status": "planned"
          },
          {
            "id": "06-02",
            "title": "Organisation des modules métier",
            "status": "planned"
          },
          {
            "id": "06-03",
            "title": "ORM et repositories",
            "status": "planned"
          },
          {
            "id": "06-04",
            "title": "Unit of Work",
            "status": "planned"
          },
          {
            "id": "06-05",
            "title": "Services applicatifs et use cases",
            "status": "planned"
          },
          {
            "id": "06-06",
            "title": "Validation des commandes",
            "status": "planned"
          },
          {
            "id": "06-07",
            "title": "Gestion centralisée des erreurs",
            "status": "planned"
          },
          {
            "id": "06-08",
            "title": "Intégration Trigenys Auth",
            "status": "planned"
          },
          {
            "id": "06-09",
            "title": "RBAC, ABAC et délégation",
            "status": "planned"
          },
          {
            "id": "06-10",
            "title": "Workers et traitements asynchrones",
            "status": "planned"
          },
          {
            "id": "06-11",
            "title": "Intégration Notify et Entitlement",
            "status": "planned"
          },
          {
            "id": "06-12",
            "title": "Observabilité backend",
            "status": "planned"
          }
        ]
      },
      {
        "id": "07",
        "title": "API Engineering",
        "tasks": [
          {
            "id": "07-01",
            "title": "Architecture REST",
            "status": "planned"
          },
          {
            "id": "07-02",
            "title": "Contrats OpenAPI",
            "status": "planned"
          },
          {
            "id": "07-03",
            "title": "DTO et validation des schémas",
            "status": "planned"
          },
          {
            "id": "07-04",
            "title": "Versionnement des API",
            "status": "planned"
          },
          {
            "id": "07-05",
            "title": "Pagination, filtres et recherche",
            "status": "planned"
          },
          {
            "id": "07-06",
            "title": "Rate Limiting",
            "status": "planned"
          },
          {
            "id": "07-07",
            "title": "Idempotence des commandes",
            "status": "planned"
          },
          {
            "id": "07-08",
            "title": "Webhooks et intégrations externes",
            "status": "planned"
          },
          {
            "id": "07-09",
            "title": "SDK et clients typés",
            "status": "planned"
          },
          {
            "id": "07-10",
            "title": "Tests de contrat",
            "status": "planned"
          }
        ]
      },
      {
        "id": "08",
        "title": "Frontend Engineering",
        "tasks": [
          {
            "id": "08-01",
            "title": "Design System et composants",
            "status": "planned"
          },
          {
            "id": "08-02",
            "title": "Architecture Next.js candidate",
            "status": "planned"
          },
          {
            "id": "08-03",
            "title": "Navigation et interfaces par rôle",
            "status": "planned"
          },
          {
            "id": "08-04",
            "title": "Tableaux de bord",
            "status": "planned"
          },
          {
            "id": "08-05",
            "title": "Grilles éditables de notes",
            "status": "planned"
          },
          {
            "id": "08-06",
            "title": "Formulaires complexes",
            "status": "planned"
          },
          {
            "id": "08-07",
            "title": "Gestion du cache client",
            "status": "planned"
          },
          {
            "id": "08-08",
            "title": "Autosave et mode offline sélectif",
            "status": "planned"
          },
          {
            "id": "08-09",
            "title": "Accessibilité et responsive design",
            "status": "planned"
          }
        ]
      },
      {
        "id": "09",
        "title": "Functional Engineering",
        "tasks": [
          {
            "id": "09-01",
            "title": "Gestion des groupes et établissements",
            "status": "planned"
          },
          {
            "id": "09-02",
            "title": "Inscriptions et transferts",
            "status": "planned"
          },
          {
            "id": "09-03",
            "title": "Gestion du personnel",
            "status": "planned"
          },
          {
            "id": "09-04",
            "title": "Emplois du temps",
            "status": "planned"
          },
          {
            "id": "09-05",
            "title": "Scolarité et présences",
            "status": "planned"
          },
          {
            "id": "09-06",
            "title": "Facturation et recouvrement",
            "status": "planned"
          },
          {
            "id": "09-07",
            "title": "Caisse, paiements et reçus",
            "status": "planned"
          },
          {
            "id": "09-08",
            "title": "Évaluations et bulletins",
            "status": "planned"
          },
          {
            "id": "09-09",
            "title": "Conseils de classe",
            "status": "planned"
          },
          {
            "id": "09-10",
            "title": "Portails parents et élèves",
            "status": "planned"
          },
          {
            "id": "09-11",
            "title": "Reporting et statistiques",
            "status": "planned"
          },
          {
            "id": "09-12",
            "title": "Imports et exports",
            "status": "planned"
          }
        ]
      },
      {
        "id": "10",
        "title": "Integration Engineering",
        "tasks": [
          {
            "id": "10-01",
            "title": "Interopérabilité Virtual Learn",
            "status": "planned"
          },
          {
            "id": "10-02",
            "title": "Synchronisation des identités",
            "status": "planned"
          },
          {
            "id": "10-03",
            "title": "Import des résultats scientifiques",
            "status": "planned"
          },
          {
            "id": "10-04",
            "title": "Intégration du prestataire de paiement",
            "status": "planned"
          },
          {
            "id": "10-05",
            "title": "Notifications et documents officiels",
            "status": "planned"
          }
        ]
      },
      {
        "id": "11",
        "title": "Quality & Reliability Engineering",
        "tasks": [
          {
            "id": "11-01",
            "title": "Tests unitaires",
            "status": "planned"
          },
          {
            "id": "11-02",
            "title": "Tests d'intégration",
            "status": "planned"
          },
          {
            "id": "11-03",
            "title": "Tests E2E",
            "status": "planned"
          },
          {
            "id": "11-04",
            "title": "Tests d'isolation des tenants",
            "status": "planned"
          },
          {
            "id": "11-05",
            "title": "Tests de sécurité",
            "status": "planned"
          },
          {
            "id": "11-06",
            "title": "Tests de résilience",
            "status": "planned"
          },
          {
            "id": "11-07",
            "title": "Tests de performance",
            "status": "planned"
          },
          {
            "id": "11-08",
            "title": "Validation ASVS et preuves de sécurité",
            "status": "planned"
          }
        ]
      },
      {
        "id": "12",
        "title": "Release & Production Engineering",
        "tasks": [
          {
            "id": "12-01",
            "title": "Environnements de déploiement",
            "status": "planned"
          },
          {
            "id": "12-02",
            "title": "Infrastructure as Code",
            "status": "planned"
          },
          {
            "id": "12-03",
            "title": "CI/CD de production",
            "status": "planned"
          },
          {
            "id": "12-04",
            "title": "Supervision et alertes",
            "status": "planned"
          },
          {
            "id": "12-05",
            "title": "Documentation utilisateur",
            "status": "planned"
          },
          {
            "id": "12-06",
            "title": "Formation des établissements",
            "status": "planned"
          },
          {
            "id": "12-07",
            "title": "Pilote terrain",
            "status": "planned"
          },
          {
            "id": "12-08",
            "title": "Corrections et stabilisation",
            "status": "planned"
          },
          {
            "id": "12-09",
            "title": "Go/No-Go",
            "status": "planned"
          },
          {
            "id": "12-10",
            "title": "Lancement commercial",
            "status": "planned"
          }
        ]
      }
    ],
    "milestones": [
      {
        "window": "Décembre 2026",
        "goal": "Cadrage, architecture et préparation des POC"
      },
      {
        "window": "Janvier–février 2027",
        "goal": "Validation du socle, grille et brouillons selon capacité"
      },
      {
        "window": "Mars–mai 2027",
        "goal": "Groupes, inscriptions, finance et résultats selon capacité"
      },
      {
        "window": "Juin 2027",
        "goal": "Démonstration / pilote des modules prêts"
      },
      {
        "window": "Juillet–août 2027",
        "goal": "Interopérabilité, corrections et hardening"
      },
      {
        "window": "Septembre 2027",
        "goal": "Go/no-go lancement conjoint avec Virtual Learn"
      },
      {
        "window": "Octobre 2027 et après",
        "goal": "Extensions selon retours et revenus"
      }
    ],
    "epics": [
      {
        "id": "E00",
        "title": "Cadrage terrain",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/2"
      },
      {
        "id": "E01",
        "title": "Foundation / POC-00/01",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/3"
      },
      {
        "id": "E02",
        "title": "Group management",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/4"
      },
      {
        "id": "E03",
        "title": "Inscriptions / personnel",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/5"
      },
      {
        "id": "E04",
        "title": "Finance / reçus",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/6"
      },
      {
        "id": "E05",
        "title": "Résultats / bulletins",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/7"
      },
      {
        "id": "E06",
        "title": "Interopérabilité",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/8"
      },
      {
        "id": "E07",
        "title": "Pilote / lancement",
        "url": "https://github.com/EagleFox31/CamerSchool/issues/9"
      }
    ]
  }
];
