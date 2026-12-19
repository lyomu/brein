// Release pipeline (p6-16, ADR 0035). Written for Jenkins; each stage is a plain command, so the
// same steps run on any CI. It has never been run on a real Jenkins: treat the first run as a test of
// the pipeline itself. Needs an agent with Docker, Node 22+ with pnpm, and JDK 25.
pipeline {
  agent any
  options { timestamps(); timeout(time: 90, unit: 'MINUTES'); disableConcurrentBuilds() }
  environment {
    CI = 'true'
    // The version the images are tagged with; used by docker-compose.selfhost.yml and the Helm chart.
    CB_VERSION = "${env.TAG_NAME ?: env.GIT_COMMIT?.take(10) ?: 'dev'}"
  }
  stages {
    stage('Install') { steps { sh 'pnpm install --frozen-lockfile' } }
    stage('Check the web side') {
      parallel {
        stage('Types')         { steps { sh 'pnpm -r typecheck' } }
        stage('Web tests')     { steps { dir('apps/web') { sh 'npx vitest run' } } }
        stage('Design system') { steps { dir('packages/design-system') { sh 'npx vitest run' } } }
      }
    }
    stage('API tests (including every release gate)') {
      // Integration tests start Postgres, Redis and MinIO themselves through Docker.
      steps { dir('services/api') { sh './mvnw -B verify' } }
      post { always { junit allowEmptyResults: true, testResults: 'services/api/target/*-reports/*.xml' } }
    }
    stage('Chat service tests') { steps { sh 'docker build --target test services/chat' } }
    stage('Dependency audit') {
      // Fails on high or critical findings in production dependencies. Low ones are reviewed by hand.
      steps { sh 'pnpm audit --prod --audit-level high' }
    }
    stage('Build images') {
      steps {
        sh 'docker build -t company-brain/api:$CB_VERSION services/api'
        sh 'docker build -t company-brain/web:$CB_VERSION -f apps/web/Dockerfile .'
        sh 'docker build -t company-brain/chat:$CB_VERSION services/chat'
      }
    }
    stage('Smoke test the stack') {
      steps {
        sh 'docker compose -f infra/compose/docker-compose.yml up -d --build mailpit minio api web chat'
        sh 'node infra/tools/load-test.mjs --seconds 10 --workers 10'
        sh 'bash infra/tools/backup-restore-check.sh'
      }
      post { always { sh 'docker compose -f infra/compose/docker-compose.yml down -v || true' } }
    }
    stage('Deploy to staging') {
      when { buildingTag() }
      // Deliberately a manual gate: a person confirms before anything leaves the build server.
      steps {
        input message: "Deploy ${env.CB_VERSION} to staging?", ok: 'Deploy'
        echo 'Push the images and run: helm upgrade --install company-brain infra/helm/company-brain -f <staging values> (see docs/operations.md).'
      }
    }
  }
}
