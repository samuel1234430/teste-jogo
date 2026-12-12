# Bloco FPS — protótipo inicial

## Rodar no computador
1. Instale Node.js 18 ou superior.
2. No terminal, entre na pasta do projeto.
3. Execute `npm install`.
4. Execute `npm start`.
5. Abra `http://localhost:3000`.

Para testar multiplayer na mesma rede, abra o endereço IP do computador servidor na porta 3000 nos outros dispositivos.

## Controles
- PC: WASD, mouse, clique para atirar, R para recarregar, Espaço para pular.
- Celular: joystick na tela, botão ATIRAR e botão PULAR.

## Incluído
- Lobby com Mata-mata em equipe e Sala de Treinamento.
- Seleção de cinco mapas.
- Treinamento com bots e modos de grupo (até 10) e duelo 1 a 1.
- Personagens blocados com submetralhadora visual.
- Obstáculos, colisão básica e bloqueio de tiros por paredes via raycast.
- Servidor Socket.IO para sincronizar posição de jogadores na mesma sala.

## Importante: estado do protótipo
Esta é uma base jogável para evolução, não um FPS comercial final. O servidor sincroniza jogadores, mas ainda faltam validação autoritativa completa de colisão/tiros no servidor, equipes reais, matchmaking público, persistência, anti-cheat, animações finais e publicação em lojas. O Three.js é carregado por CDN, então a primeira execução precisa de internet.
