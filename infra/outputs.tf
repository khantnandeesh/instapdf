output "service_urls" {
  description = "Cloud Run URLs per environment."
  value       = { for env, s in google_cloud_run_v2_service.web : env => s.uri }
}

output "wif_provider" {
  description = "Set as GitHub repo variable GCP_WIF_PROVIDER."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "deployer_sa_emails" {
  description = "Set as GitHub repo variables GCP_DEPLOYER_SA_STAGING / GCP_DEPLOYER_SA_PROD."
  value       = { for env, sa in google_service_account.deployer : env => sa.email }
}

output "runtime_sa_emails" {
  description = "Cloud Run runtime service account per environment."
  value       = { for env, sa in google_service_account.web_runtime : env => sa.email }
}

output "artifact_registry_url" {
  description = "Docker repository URL (images: <this>/web:<git sha>, releases also :v*)."
  value       = "${google_artifact_registry_repository.containers.location}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.containers.repository_id}"
}

output "jobs_buckets" {
  description = "Bucket for temporary job files, per environment."
  value       = { for env, b in google_storage_bucket.jobs : env => b.name }
}

output "fonts_bucket" {
  description = "Public bucket of the font library. FONTS_ORIGIN is https://storage.googleapis.com/<this>."
  value       = google_storage_bucket.fonts.name
}

output "fonts_publisher_sa_email" {
  description = "Identity of the publish-fonts workflow."
  value       = google_service_account.fonts_publisher.email
}

output "budget_topic" {
  description = "Pub/Sub topic the budget publishes to. Publish a test reading here to try the hard stop (infra/README.md)."
  value       = google_pubsub_topic.budget.id
}

output "worker_urls" {
  description = "Worker addresses per environment. The deploy workflows read them from Cloud Run and set WORKER_URL on the web services."
  value       = { for env, s in google_cloud_run_v2_service.worker : env => s.uri }
}

output "render_urls" {
  description = "Renderer addresses per environment. The deploy workflows read them from Cloud Run and set RENDER_URL on the worker and web services."
  value       = { for env, s in google_cloud_run_v2_service.render : env => s.uri }
}
