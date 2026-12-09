import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

// Infrastructure as Code for the DOU vacancy tracker (replaces railway.json).
// Railway does not read this file on deploy: change infra with `railway config plan`
// and then `railway config apply`. Anything removed from here is deleted on apply.
//
// This repository manages only its own resources in the environment.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "vacancies";

export default defineRailway(() => {
  // Holds seen_vacancies.json so already-sent vacancies survive redeploys.
  const data = volume("vacancies-volume", { region: "europe-west4-drams3a", sizeMB: 500 });

  const vacancies = service("vacancies", {
    source: github("mysterious25/vacancies", { branch: "main" }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    deploy: {
      startCommand: "node dist/server.js",
      // Restart policy left at Railway's default (ON_FAILURE, 10 retries): the API stores
      // the default as null, so pinning it here shows as a permanent diff in plan.
    },
    volumeMounts: { "/data": data },
    variables: {
      // Secrets: values live only in Railway; preserve() keeps whatever is set there.
      TELEGRAM_BOT_TOKEN: preserve(),
      TELEGRAM_CHAT_ID: preserve(),
      TELEGRAM_BOT_TOKEN_GRAPHIC_DESIGNER: preserve(),
      TELEGRAM_CHAT_ID_GRAPHIC_DESIGNER: preserve(),
      MANUAL_TRIGGER_SECRET: preserve(),
      JINA_API_KEY: preserve(),
      AUTH_API_KEY: preserve(),

      SEEN_FILE: "/data/seen_vacancies.json",
      DOU_SEARCH: "React, graphic designer",
      ONLY_TODAY: "true",
      CHECK_INTERVAL_MINUTES: "5",
      MAX_SEEN: "100",
    },
  });

  return project("proactive-liberation", {
    resources: [vacancies, data],
  });
});
