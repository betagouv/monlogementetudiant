import * as fs from 'node:fs'
import * as path from 'node:path'
import { program } from 'commander'
import { closeDb } from '~/server/db'
import { CRON_COMMANDS, jobNameFromArgv, notifyCronFailure } from '~/server/jobs/cron-failure'
import { skipJobRun } from '~/server/jobs/job-run'
import { acquireCommandLock, type TCommandLock } from './command-lock'
import { backfillAlertJobsCommand } from './commands/backfill-alert-jobs'
import { backfillBrevoContacts } from './commands/backfill-brevo-contacts'
import { backfillBrevoOwners } from './commands/backfill-brevo-owners'
import { backfillCacheControl } from './commands/backfill-cache-control'
import { backfillGeocoding } from './commands/backfill-geocoding'
import { backfillImageVariants } from './commands/backfill-image-variants'
import { backfillReminderEventsCommand } from './commands/backfill-reminder-events'
import { backupDb } from './commands/backup-db'
import { captureAvailabilitySnapshotCommand } from './commands/capture-availability-snapshot'
import { captureMonthlyMetrics } from './commands/capture-monthly-metrics'
import { checkApplicationsInactivityCommand } from './commands/check-applications-inactivity'
import { compareCrous } from './commands/compare-crous'
import { cronSelftest } from './commands/cron-selftest'
import { demoteBailleurAdmins } from './commands/demote-bailleur-admins'
import { detectAlertJobsCommand } from './commands/detect-alert-jobs'
import { expireAlertsCommand } from './commands/expire-alerts'
import { healthcheck, healthcheckCities } from './commands/healthcheck'
import { importBackup } from './commands/import-backup'
import { importCrousRents } from './commands/import-crous-rents'
import { importCrousSurfaces } from './commands/import-crous-surfaces'
import { importCrousTypologies } from './commands/import-crous-typologies'
import { migrate, postdeploy } from './commands/migrate'
import { purgeContactRequests } from './commands/purge-contact-requests'
import { purgeInactiveAccounts } from './commands/purge-inactive-accounts'
import { purgeLogs } from './commands/purge-logs'
import { resetStaleAvailabilityCommand } from './commands/reset-stale-availability'
import { seedAlertSnapshotCommand } from './commands/seed-alert-snapshot'
import { sendAvailabilityRecapCommand } from './commands/send-availability-recap'
import { sendContactDigestCommand } from './commands/send-contact-digest'
import { sendGoalRemindersCommand } from './commands/send-goal-reminders'
import { sendOutcomeSurveysCommand } from './commands/send-outcome-surveys'
import { splitDescriptions } from './commands/split-descriptions'
import { auditStorage } from './commands/storage/auditStorage'
import { uploadImages } from './commands/upload-images'
import { verifyRamsese } from './commands/verify-ramsese'
import { runImport, runSync } from './factory'
import { captureCliException } from './sentry'
import { trackJobRun } from './track-job-run'

program.name('mle').description('MLE CLI tools')

program
  .command('backfill-brevo-contacts')
  .description('Rattrape les contacts Brevo de toute la base (étudiants + gestionnaires, admins exclus)')
  .option('--dry-run', 'Simuler sans appeler Brevo')
  .option('--verbose', 'Afficher chaque contact traité')
  .option('--limit <n>', "Limiter le nombre d'utilisateurs", parseInt)
  .option('--batch-size <n>', 'Nombre de requêtes Brevo en parallèle par lot', parseInt)
  .action((opts) => backfillBrevoContacts(opts))

program
  .command('backfill-brevo-owners')
  .description('Rattrape les contacts Brevo des gestionnaires uniquement (role owner), avec log des codes HTTP Brevo')
  .option('--dry-run', 'Simuler sans appeler Brevo')
  .option('--verbose', 'Afficher chaque contact traité')
  .option('--limit <n>', 'Limiter le nombre de gestionnaires', parseInt)
  .option('--batch-size <n>', 'Nombre de requêtes Brevo en parallèle par lot', parseInt)
  .action((opts) => backfillBrevoOwners(opts))

program
  .command('backfill-geocoding')
  .description('Recale les geom aberrantes et les city_id mal résolus des adresses de résidences')
  .option('--phase <phase>', 'report (défaut) | geom | city', 'report')
  .option('--apply', 'Écrire en base (par défaut : dry-run)')
  .option('--verbose', 'Afficher chaque ligne traitée')
  .option('--limit <n>', "Limiter le nombre d'adresses examinées", parseInt)
  .option('--csv <path>', 'Écrire le rapport détaillé dans un CSV')
  .action((opts) => backfillGeocoding({ ...opts, dryRun: !opts.apply }))

program
  .command('backfill-cache-control')
  .description("Pose le Cache-Control immuable sur les médias S3 déposés avant l'ajout de l'en-tête à l'upload")
  .option('--dry-run', 'Lister les objets à corriger sans écrire')
  .option('--verbose', 'Afficher chaque objet traité')
  .option('--limit <n>', "Limiter le nombre d'objets", parseInt)
  .option('--concurrency <n>', 'Nombre de requêtes S3 en parallèle (défaut : 20)', parseInt)
  .option(
    '--prefix <prefix>',
    'Préfixe S3 à traiter, répétable (défaut : tout le bucket, hors image-cache/, purges/ et non-images)',
    (value: string, previous: string[] | undefined) => [...(previous ?? []), value],
  )
  .action((opts) => backfillCacheControl(opts))

program
  .command('backfill-image-variants')
  .description("Génère les variantes WebP des photos S3 déposées avant leur calcul à l'upload")
  .option('--dry-run', 'Compter les images à traiter sans écrire')
  .option('--verbose', 'Afficher chaque image traitée')
  .option('--limit <n>', "Limiter le nombre d'images", parseInt)
  .option('--concurrency <n>', "Nombre d'images traitées en parallèle (défaut : 2)", parseInt)
  .option('--prefix <prefix>', 'Préfixe S3 à traiter (défaut : tout le bucket)')
  .action((opts) => backfillImageVariants(opts))

program
  .command('demote-bailleur-admins')
  .description('Aligne les rôles bailleurs sur un CSV : colonne « admin » vide → gestionnaire, « oui » → administrateur')
  .requiredOption('--file <path>', 'Chemin du CSV (colonnes attendues : email, admin)')
  .option('--apply', 'Écrire en base (par défaut : dry-run)')
  .option('--no-promote', 'Ne pas promouvoir les lignes « oui » : limiter le run aux rétrogradations')
  .option('--verbose', 'Afficher chaque compte traité')
  .option('--limit <n>', 'Limiter le nombre de lignes CSV lues', parseInt)
  .option('--allow-no-admin', 'Forcer même si un bailleur se retrouve sans administrateur')
  .action((opts) => demoteBailleurAdmins({ ...opts, dryRun: !opts.apply }))

program.command('migrate').description('Apply Drizzle migrations').action(migrate)

program.command('postdeploy').description('Hook postdeploy Scalingo : migrations, sauf si SKIP_POSTDEPLOY_MIGRATE').action(postdeploy)

program
  .command('purge-logs')
  .description('Purge les tables append-only au-delà de leur rétention, après archivage NDJSON dans S3')
  .option('--dry-run', 'Compter sans supprimer')
  .option('--verbose', 'Afficher le détail par table')
  .option(
    '--retention-months <n>',
    'Forcer la rétention de toutes les tables (défaut : propre à chaque table, voir purge-logs.ts)',
    parseInt,
  )
  .option('--max-rows <n>', 'Plafond de lignes par table et par run (défaut : 2000000)', parseInt)
  .option(
    '--table <name>',
    'Ne purger qu’une table (tracking_event, activity_log, alert_job, import_job, login_attempt, session, verification)',
  )
  .option('--no-archive', 'Supprimer sans déposer d’archive dans S3')
  // Commander expose `--no-archive` sous la forme `archive: false` : on le retraduit en
  // `noArchive` pour que la commande garde une option positive côté API.
  .action((opts) => purgeLogs({ ...opts, noArchive: opts.archive === false }))

program
  .command('compare-crous <file>')
  .description('Compare les donnees CROUS du XLSX avec les residences CROUS en BDD')
  .option('--owner <name-or-slug>', 'Owner CROUS a comparer', 'crous')
  .option('--csv <path>', 'Ecrire le rapport dans un fichier CSV')
  .option('--json', 'Afficher les incoherences en JSON')
  .option('--verbose', 'Afficher toutes les incoherences')
  .option('--limit <n>', 'Limiter le nombre de residences du fichier', parseInt)
  .option('--exit-code', 'Retourner un code 1 si des incoherences sont detectees')
  .action((file, opts) => compareCrous(file, opts))

program
  .command('import-crous-surfaces <file>')
  .description('Importe les superficies min/max par typologie depuis le XLSX CROUS')
  .option('--owner <name-or-slug>', 'Owner CROUS a mettre a jour', 'crous')
  .option('--dry-run', 'Simuler sans modifier la BDD')
  .option('--verbose', 'Afficher les residences traitees')
  .option('--limit <n>', 'Limiter le nombre de residences du fichier', parseInt)
  .action((file, opts) => importCrousSurfaces(file, opts))

program
  .command('import-crous-rents <file>')
  .description('Importe les loyers min/max par typologie depuis le XLSX CROUS')
  .option('--owner <name-or-slug>', 'Owner CROUS a mettre a jour', 'crous')
  .option('--dry-run', 'Simuler sans modifier la BDD')
  .option('--verbose', 'Afficher les residences traitees')
  .option('--limit <n>', 'Limiter le nombre de residences du fichier', parseInt)
  .option('--report <path>', 'Ecrire un rapport CSV avant/apres des loyers par typologie')
  .action(async (file, opts) => {
    try {
      await importCrousRents(file, opts)
    } finally {
      await closeDb()
    }
  })

program
  .command('import-crous-typologies <file>')
  .description('Importe les compteurs de typologies et colocation depuis le XLSX CROUS')
  .option('--owner <name-or-slug>', 'Owner CROUS a mettre a jour', 'crous')
  .option('--dry-run', 'Simuler sans modifier la BDD')
  .option('--verbose', 'Afficher les residences traitees')
  .option('--limit <n>', 'Limiter le nombre de residences du fichier', parseInt)
  .option('--replace', 'Remplacer les compteurs de typologies absents par null')
  .action((file, opts) => importCrousTypologies(file, opts))

program
  .command('backup-db')
  .description('Copie le dernier backup Scalingo de la base dans le bucket S3 de sauvegarde (production uniquement)')
  .option('--dry-run', 'Afficher le backup retenu, la clé calculée et les purges, sans rien écrire')
  .option('--verbose', 'Détailler les objets conservés et supprimés')
  .action((opts) => backupDb(opts))

program
  .command('import-backup')
  .description('Import Scalingo backup into local DB')
  .option('--backup-path <path>', 'Use a local backup file instead of downloading')
  .option('--skip-download', 'Skip download, use existing backup in /tmp/jde-backup/')
  .action(importBackup)

// Import commands (arpej-ibail)
program
  .command('import <type>')
  .description('Import de données (arpej-ibail, crous, csv, fac-habitat)')
  .option('--dry-run', 'Simuler sans modifier la BDD')
  .option('--verbose', 'Afficher les détails')
  .option('--limit <n>', "Limiter le nombre d'éléments", parseInt)
  .option('--file <path>', 'Chemin vers un fichier JSON local')
  .option('--source <name>', 'Identifiant de la source externe')
  .option('--owner-id <id>', 'Id du bailleur (prioritaire sur le slug et le nom)', parseInt)
  .option('--owner-slug <slug>', 'Slug du bailleur (prioritaire sur le nom)')
  .action((type, opts) => runImport(type, opts))

// Sync commands (cities, rents, students, stats)
program
  .command('sync <type>')
  .description('Synchronisation (cities, rents, students, stats)')
  .option('--dry-run', 'Simuler sans modifier la BDD')
  .option('--verbose', 'Afficher les détails')
  .option('--force', 'Forcer la mise à jour')
  .option('--date <date>', 'Date de référence (YYYY-MM-DD)')
  .option('--from <date>', 'Date de début pour sync en batch (YYYY-MM-DD)')
  .option('--to <date>', 'Date de fin pour sync en batch (YYYY-MM-DD, défaut: hier)')
  .option('--only <type>', 'Sync uniquement stats ou events (stats, events)')
  .action((type, opts) => runSync(type, opts))

program
  .command('upload-images <dir>')
  .description('Upload des images depuis un dossier local vers S3 (un sous-dossier = un groupe)')
  .requiredOption('--name <name>', 'Nom du gestionnaire (ex: aclef, acm-habitat)')
  .action((dir, opts) => uploadImages(dir, opts))

program
  .command('healthcheck')
  .description('Vérifie la cohérence des résidences publiées (city_id, URLs)')
  .option('--verbose', 'Afficher le détail de chaque résidence')
  .option('--fetch', 'Tester les URLs en HTTP (nécessite le serveur Next.js)')
  .option('--base-url <url>', 'URL de base pour les tests HTTP', 'http://localhost:3000')
  .action((opts) => healthcheck(opts))

program
  .command('healthcheck-cities')
  .description('Vérifie les pages villes en HTTP (GET /trouver-un-logement-etudiant/ville/{slug})')
  .option('--verbose', 'Afficher le détail de chaque ville')
  .option('--base-url <url>', 'URL de base pour les tests HTTP', 'http://localhost:3000')
  .action((opts) => healthcheckCities(opts))

program
  .command('audit-storage')
  .description('Audite le stockage S3 : URLs cassées et fichiers non référencés en base')
  .option('--csv <dir>', 'Écrire les rapports CSV dans ce dossier')
  .option('--verbose', 'Afficher le détail de chaque problème')
  .option('--write', 'Appliquer les corrections (URLs cassées retirées de la base, fichiers orphelins supprimés de S3)')
  .action((opts) => auditStorage(opts))

program
  .command('split-descriptions')
  .description('Découpe la description des résidences en rubriques (accroche, localisation, services, accueil, modalités, autre)')
  .option('--csv [path]', 'Écrire le découpage dans un CSV (ouvrable dans Excel), sans rien appliquer')
  .option('--write', 'Écrire les rubriques en base (par défaut : dry-run)')
  .option('--dry-run', 'Simuler sans écrire, même avec --write')
  .option('--force', 'Écraser les rubriques des résidences déjà découpées')
  .option('--owner <id-or-slug>', 'Limiter à un gestionnaire')
  .option('--limit <n>', 'Limiter le nombre de résidences', parseInt)
  .option('--verbose', 'Afficher le découpage de chaque résidence')
  .action((opts) => splitDescriptions(opts))

program
  .command('seed-alert-snapshot')
  .description('Amorce le snapshot de dispo (baseline) — à jouer une fois avant la détection événementielle')
  .option('--dry-run', 'Simuler sans modifier le snapshot')
  .action((opts) => seedAlertSnapshotCommand(opts))

program
  .command('backfill-alert-jobs')
  .description('Vague initiale : enfile les jobs pour le stock déjà dispo qui matche les alertes existantes (envoi de masse ponctuel)')
  .option('--dry-run', 'Simuler sans enfiler de jobs')
  .option('--verbose', 'Afficher le nombre de jobs candidats')
  .action((opts) => backfillAlertJobsCommand(opts))

program
  .command('backfill-reminder-events')
  .description(
    'Rattrape depuis l’API Brevo les statuts (remis, ouvert…) des relances envoyées avant le webhook ; lent : 5 requêtes Brevo par minute',
  )
  .option('--from <date>', 'Début AAAA-MM-JJ (défaut : première relance enregistrée)')
  .option('--to <date>', 'Fin AAAA-MM-JJ (défaut : aujourd’hui)')
  .option('--dry-run', 'Lire Brevo sans écrire en base')
  .option('--verbose', 'Afficher chaque page lue')
  .action((opts) => backfillReminderEventsCommand(opts))

program
  .command('detect-alert-jobs')
  .description("Détecte les hausses de disponibilité et crée les jobs d'alerte (pending)")
  .option('--dry-run', 'Simuler sans créer de jobs ni modifier le snapshot')
  .option('--verbose', 'Afficher le détail des hausses détectées')
  .action((opts) => detectAlertJobsCommand(opts))

program
  .command('expire-alerts')
  .description('Relance les alertes de plus de 3 mois (template 46) puis désactive celles sans réaction après 7 jours (template 48)')
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher le détail des alertes relancées/désactivées')
  .option('--force', 'Envoyer et désactiver même hors production (recette)')
  .action((opts) => expireAlertsCommand(opts))

program
  .command('check-applications-inactivity')
  .description(
    'Alerte puis suspend la réception des candidatures des résidences inactives (candidatures non traitées à 14 j, disponibilités non mises à jour à 30 j, suspension 7 j après l’alerte)',
  )
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher la décision prise pour chaque résidence')
  .option('--owner <slug>', 'Limiter au bailleur donné ; actif et envoie les e-mails même hors production (recette)')
  .action((opts) => checkApplicationsInactivityCommand(opts))

program
  .command('send-contact-digest')
  .description('Récapitulatif quotidien envoyé aux gestionnaires : demandes de contact confirmées la veille, par résidence')
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher le détail par destinataire')
  .option('--owner <slug>', 'Limiter au bailleur donné ; actif et envoie les e-mails même hors production (recette)')
  .action((opts) => sendContactDigestCommand(opts))

program
  .command('send-goal-reminders')
  .description('Rappel aux étudiants des objectifs personnalisés arrivés à échéance et non terminés (un seul rappel par objectif)')
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher le détail par destinataire')
  .option('--force', 'Envoyer les e-mails même hors production (recette)')
  .action((opts) => sendGoalRemindersCommand(opts))

program
  .command('send-outcome-surveys')
  .description(
    'Enquête d’attribution : demande aux étudiants contactés depuis 7 jours s’ils ont obtenu un logement (un seul envoi par demande)',
  )
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher le détail par destinataire')
  .option('--force', 'Envoyer les e-mails même hors production (recette)')
  .action((opts) => sendOutcomeSurveysCommand(opts))

program
  .command('reset-stale-availability')
  .description(
    'Repasse en « non communiquée » les disponibilités non mises à jour depuis 30 jours, 7 jours après l’alerte (hors bailleurs importés)',
  )
  .option('--dry-run', 'Simuler sans envoyer ni modifier la BDD')
  .option('--verbose', 'Afficher la décision prise pour chaque résidence')
  .option('--owner <slug>', 'Limiter au bailleur donné ; actif et envoie les e-mails même hors production (recette)')
  .action((opts) => resetStaleAvailabilityCommand(opts))

program
  .command('send-availability-recap')
  .description('Récap mensuel des disponibilités renseignées, avec lien « Rien n’a changé » (hors bailleurs importés)')
  .option('--dry-run', 'Simuler sans envoyer')
  .option('--verbose', 'Afficher chaque résidence récapitulée')
  .option('--owner <slug>', 'Limiter au bailleur donné ; actif et envoie les e-mails même hors production (recette)')
  .action((opts) => sendAvailabilityRecapCommand(opts))

program
  .command('capture-monthly-metrics')
  .description('Relevé nocturne : recopie les candidatures dans application_fact et fige les métriques du mois courant')
  .option(
    '--backfill-months <n>',
    'Reconstituer aussi les compteurs des N mois précédents (fiable sur 6 mois au plus : les événements sont conservés 7 mois)',
    (value: string) => Number(value),
  )
  .action((opts) => captureMonthlyMetrics(opts))

program
  .command('capture-availability-snapshot')
  .description('Fige le relevé mensuel du suivi des disponibilités par gestionnaire (progression dans le temps)')
  .option('--dry-run', 'Compter sans écrire en BDD')
  .option(
    '--date <AAAA-MM-JJ>',
    "Enregistrer le relevé à cette date (remplace celui qui s'y trouve), avec l'état actuel des disponibilités",
  )
  .action((opts) => captureAvailabilitySnapshotCommand(opts))

program
  .command('purge-contact-requests')
  .description('Purge RGPD : supprime les demandes visiteur non confirmées, anonymise les demandes expirées')
  .option('--dry-run', 'Compter sans modifier la BDD')
  .action((opts) => purgeContactRequests(opts))

program
  .command('purge-inactive-accounts')
  .description('Purge RGPD : rappels à 6 mois, 3 mois et 15 jours, puis suppression des comptes étudiants sans connexion depuis 24 mois')
  .option('--dry-run', 'Compter sans modifier la BDD')
  .action((opts) => purgeInactiveAccounts(opts))

program
  .command('verify-ramsese')
  .description('Vérifie la connectivité RAMSESE + le parsing des établissements (à lancer en one-off Scalingo)')
  .option('--cp <codePostal>', 'Code postal à tester', '94000')
  .option('--insee <codes>', 'Codes INSEE directs (séparés par des virgules), court-circuite geo.api')
  .option('--slug <slug>', 'Résidence : récupère CP + coordonnées depuis la BDD (prioritaire)')
  .option('--lat <lat>', 'Latitude de la résidence pour le calcul de distance')
  .option('--lng <lng>', 'Longitude de la résidence pour le calcul de distance')
  .option('--limit <n>', 'Limiter le nombre de détails UAI affichés', parseInt)
  .option('--concurrency <n>', 'Nb de requêtes détail en parallèle (pool borné, défaut 8)', parseInt)
  .option('--no-natures', 'Ne pas filtrer par la liste blanche métier (diagnostic)')
  .option('--national', 'Périmètre national : liste blanche des natures, sans filtre par localisation')
  .option('--etats <codes>', 'Sonde : envoie un critère `etats` (ex. 1) au filtre RAMSESE — un 400 = critère non supporté')
  .option('--json <fichier>', 'Écrire la liste complète des établissements (non tronquée) dans ce fichier .json')
  .option('--dump', 'Afficher le payload JSON complet du 1er UAI')
  .action((opts) => verifyRamsese(opts))

program
  .command('cron-selftest')
  .description("Lève une erreur volontaire pour valider la chaîne d'alerte des crons (mail + Sentry)")
  .action(cronSelftest)

/**
 * Commandes locales, non versionnées (`apps/worker/local/` est dans .gitignore).
 *
 * Chaque fichier du dossier exporte par défaut une fonction qui reçoit `program` et y
 * enregistre ses commandes. Le dossier peut être absent : le CLI reste alors utilisable en
 * l'état, sans import cassé ni commande fantôme.
 */
function registerLocalCommands(): void {
  if (process.env.SCALINGO_APP || process.env.NEXT_PUBLIC_APP_ENV === 'staging' || process.env.NEXT_PUBLIC_APP_ENV === 'production') {
    return
  }

  const localDir = path.join(__dirname, 'local')
  if (!fs.existsSync(localDir)) return

  for (const file of fs.readdirSync(localDir).sort()) {
    if (!/\.(ts|js)$/.test(file) || file.endsWith('.d.ts')) continue
    const module = require(path.join(localDir, file))
    const register = module.default ?? module.register
    if (typeof register === 'function') register(program)
  }
}

// Doit rester avant le parsing, sinon les commandes locales ne sont pas encore déclarées.
registerLocalCommands()

const positiveInt = (value: string | undefined): number | null => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

// Filet unique pour toutes les commandes : si un job planifié échoue, on remonte l'erreur
// dans Sentry et par mail avant de sortir en échec. Les commandes lancées à la main ne
// notifient pas — leur erreur est déjà sous les yeux de qui les a lancées.
async function main() {
  const startedAt = new Date()
  const job = jobNameFromArgv(process.argv)
  const jobRunId = positiveInt(process.env.JOB_RUN_ID)
  let lock: TCommandLock | null = null
  try {
    // Une seule exécution à la fois par commande planifiée, lancée par le cron ou à la main.
    if (CRON_COMMANDS.has(job)) {
      lock = await acquireCommandLock(job)
      if (!lock) {
        console.warn(`« ${job} » tourne déjà : ce passage est ignoré.`)
        if (jobRunId !== null) await skipJobRun(jobRunId)
        return
      }
    }
    await trackJobRun({
      jobRunId,
      timeoutMs: positiveInt(process.env.JOB_TIMEOUT_MS),
      job,
      startedAt,
      run: async () => {
        await program.parseAsync()
      },
    })
  } catch (error) {
    console.error(error)

    if (CRON_COMMANDS.has(job)) {
      await captureCliException(error)
      await notifyCronFailure({ job, error, startedAt })
    }

    process.exitCode = 1
  } finally {
    await lock?.release().catch(() => undefined)
  }
}

void main()
