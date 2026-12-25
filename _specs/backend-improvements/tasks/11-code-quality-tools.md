# 11: Code Quality Tools

**Статус:** done

**Блокируется:** 09

**Закрывает критерии:** К9

## Что построить

ESLint проверяет код на ошибки и стиль (no-unused-vars, no-console warn, prefer-const), Prettier форматирует файлы в единый стиль. Husky pre-commit hook автоматически запускает линтер и тесты перед коммитом, блокирует коммит если проверки не прошли. Команды npm run lint и npm run format доступны для ручного запуска.

## Критерии приёмки

- [ ] `eslint.config.mjs` создан с правилами для Node.js ESM
- [ ] ESLint настроен на файлы **/*.mjs, ecmaVersion 2024, sourceType module
- [ ] Правила включены: no-unused-vars error, no-console warn, prefer-const error
- [ ] `.prettierrc.json` создан с настройками: semi true, singleQuote true, trailingComma es5, printWidth 120
- [ ] package.json содержит scripts: `"lint": "eslint ."`, `"format": "prettier --write ."`
- [ ] Husky установлен через `npx husky init`
- [ ] `.husky/pre-commit` hook создан с командами: npm run lint && npm test
- [ ] Pre-commit hook блокирует коммит при ошибках линтера или падении тестов
- [ ] Весь существующий код проходит eslint без errors (warnings допустимы)
- [ ] .eslintignore содержит: node_modules/, dist/, logs/, desktop/staging/
- [ ] .prettierignore содержит: node_modules/, dist/, logs/, package-lock.json
