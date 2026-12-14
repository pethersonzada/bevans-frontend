# Contratos compartilhados

Testes de paridade verificam o contrato de calendário civil, estados e operações HTTP sem duplicar regras de autorização. O mobile e o web mantêm adaptadores de autenticação e validações próprias: o Android exige ordem no registro; o web verifica soma de contadores. A extração do runtime virá em commits separados, após validar a resolução de módulos Expo/Metro e a Vercel. Nenhum pacote vazio foi criado para simular compartilhamento.

## Fase 4
- `maps/index.ts`: geometria e validação de coordenadas.
- `navigation/index.ts`: motor de GPS e orientação puro.
- Consumidores: reexports Android e adaptador `apps/web/app/lib/orientacao-web.mjs`. Pacotes restantes não implementados; ver `docs/paridade-funcional.md`.
