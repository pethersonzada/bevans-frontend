# Laboratório Android Navigation SDK (não produção)

POC fonte isolada: aplicativo com applicationId com.bevans.navpoc, não registrado no Expo ou na aplicação principal. Não possui API de passageiros, autenticação BeVans, embarque, desembarque ou conclusão de parada. Snapshot sintético LAB-A/LAB-B; solicita exclusivamente uma próxima parada. Chegada é uma sugestão, nunca alteração operacional. O contrato Kotlin é independente e testável sem Android.

## Teste sem credenciais

A partir desta pasta, com Kotlin e Java instalados:

    kotlinc app/src/main/java/com/bevans/navpoc/ContratoOperacional.kt tests/ContratoOperacionalTest.kt -include-runtime -d /tmp/bevans-nav-contract.jar
    java -jar /tmp/bevans-nav-contract.jar

## Build controlado (ainda não executado nesta entrega)

JDK 17, Gradle 8.11.1, Android SDK 35. Usar conta/projeto Mapbox de laboratório, orçamento baixo e tokens exclusivos. Definir MAPBOX_DOWNLOADS_TOKEN (secret somente de download) e MAPBOX_PUBLIC_TEST_TOKEN (público restrito). Nunca versionar tokens, local.properties ou APK. A partir desta pasta:

    gradle --no-daemon :app:assembleDebug
    adb install -r app/build/outputs/apk/debug/app-debug.apk

Abrir somente em bancada, iniciar explicitamente com duas coordenadas sintéticas e localização autorizada. Parar ao sair do app. Não há validação de background, renderização do mapa, bridge React Native, persistência ou compatibilidade binária com o app principal. Não usar com motorista em condução. O objetivo é medir raw/matched, estados, distância, duração e manobra; reroute deve ser ensaiado com observação da rota e desvio, não presumido. Não há chamadas automáticas de teste ao provedor. O código do SDK ainda precisa de compilação/validação e revisão de permissões; não anunciar a POC como aprovada.

## Comparação e custo

Versão fixada 3.23.1 para estudar compatibilidade com Maps 11.23.1 e Core Common 24.23.1. Verificar árvore efetiva de dependências, NDK de páginas 16KB e integração via módulo Expo e novo APK. O SDK oferece localização ajustada, route progress e reroute; disponibilidade em campo não é garantida. No plano por viagens, a cobrança pode contar cada perna entre waypoints; mudanças de waypoints podem ser novas viagens. Avaliar MAUs, número de pernas, sessões, solicitações fora da sessão, termos do contrato real e teto de gastos antes de teste em escala. O SDK não deve contornar o gateway e suas quotas em produção. Não há comparação financeira real sem conta, volume e cotação. Fase de integração precisa de flag, snapshot autenticado, reconciliação de revisão, chegada operacional exclusivamente no backend e rollback.

Referências oficiais:
- https://docs.mapbox.com/android/navigation/releases/
- https://docs.mapbox.com/android/navigation/guides/install/
- https://docs.mapbox.com/android/navigation/guides/turn-by-turn-navigation/build-the-route/
- https://docs.mapbox.com/android/navigation/guides/turn-by-turn-navigation/route-progress/
- https://docs.mapbox.com/android/navigation/guides/pricing/
- https://docs.expo.dev/modules/overview/

Status: contrato Kotlin compilado e testado isoladamente; cliente Android não compilado, não instalado, sem teste Mapbox real.
