# Projet Quick Keys Bridge

- Node.js 24, modules ES, API HTTP locale et interface sans framework.
- Lancer `npm test` pour la suite locale. Elle ne requiert ni matériel ni dépendance native.
- `denon.mjs` concentre le protocole observé sur l’AVR-X2800H. `hardware.mjs` contient les appels HID. `bridge.mjs` coordonne les entrées, les lectures de l’ampli et le rendu OLED.
- Garder l’ampli simulé dans les tests. Le niveau du subwoofer en production doit venir de la lecture du Denon.
