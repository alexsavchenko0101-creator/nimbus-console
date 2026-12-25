# 14: CI/CD Pipeline

**Статус:** done

**Блокируется:** 09, 11

**Закрывает критерии:** К12

## Что построить

GitHub Actions workflow автоматически запускает тесты, линтер и build на каждый push/PR. CI pipeline использует Node.js 20, устанавливает dependencies через npm ci, запускает npm run lint, npm test, npm run build. При ошибке на любом шаге workflow падает, PR блокируется до исправления. Результаты отображаются в GitHub UI с детальными логами.

## Критерии приёмки

- [ ] `.github/workflows/ci.yml` создан с именем "CI"
- [ ] Workflow триггерится на: push to any branch, pull_request to any branch
- [ ] Job "test" запускается на: ubuntu-latest
- [ ] Steps включают: checkout@v3, setup-node@v3 с node-version 20
- [ ] Step "Install dependencies" запускает: npm ci
- [ ] Step "Lint" запускает: npm run lint
- [ ] Step "Test" запускает: npm test
- [ ] Step "Build" запускает: npm run build
- [ ] При ошибке на любом шаге workflow помечается failed
- [ ] Workflow статус отображается в PR как check: CI / test
- [ ] Workflow badge можно добавить в README (опционально)
- [ ] Workflow логи доступны в Actions tab с детальным выводом каждого шага
- [ ] При успешном прохождении всех шагов workflow помечается passed
