# NEX STRIKE — protótipo inicial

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
Esta é uma base jogável para evolução, não um FPS comercial final. O servidor sincroniza jogadores, mas ainda faltam validação autoritativa completa de colisão/tiros no servidor, equipes reais, matchmaking pàblico, persistência, anti-cheat, animações finais e publicação em lojas. O Three.js é carregado por CDN, então a primeira execução precisa de internet.

## Atualização — salas e validação básica no servidor
- O servidor agora separa salas por modo, mapa e tipo de partida, criando instâncias adicionais quando uma sala atinge o limite.
- Limite de 10 participantes em salas de equipe/treinamento e 2 no modo 1 a 1.
- Atribuição alternada de equipe no modo `team` e retorno ao cliente da equipe e ocupação da sala.
- Movimento recebido é limitado por velocidade e testado contra os obstáculos fixos principais e o perímetro da arena, com deslizamento por eixo.

### Limitações que permanecem
A validação de movimento é uma primeira camada, não um sistema anti-cheat completo. A geometria de colisão do servidor ainda não inclui as coberturas aleatórias geradas no cliente. Os tiros e dano ainda são calculados no cliente; portanto, o bloqueio