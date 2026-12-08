// Tema antes de a página desenhar (sem piscar): escuro é o padrão; claro só se a pessoa escolheu.
// Fica num arquivo, e não dentro do index.html, porque a política de segurança (public/_headers) não deixa script embutido.
try { if (localStorage.getItem('tema') !== 'claro') document.documentElement.classList.add('escuro'); } catch (e) { document.documentElement.classList.add('escuro'); }
