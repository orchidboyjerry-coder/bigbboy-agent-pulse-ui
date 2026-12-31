<p align="center">
  <img src="./assets/icon.png" alt="Logo oficial de BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Sigue en el grafo de Obsidian qué notas leen o modifican tus agentes de IA · <code>0.16.2</code></strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md"><strong>Español</strong></a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

Cada nota es una estrella. BigBBoy usa los enlaces visibles para agruparlas alrededor de un máximo de siete notas centrales. Abre la vista de grafo de Obsidian para ver tus propios sistemas. Puedes explorar el grafo sin cuenta de IA y sin activar la demostración.

![Grafo en modo oscuro con sistemas de estrellas, el ojo de Codex y dos bots](./assets/r16-galaxies.png)

*Ejemplo con 257 notas de prueba, 236 enlaces y actividad simulada. La forma de los grupos depende de los enlaces de tu bóveda y de los filtros activos.*

## Instalación

**Obsidian de escritorio 1.7.2 o posterior.** Abre los complementos de la comunidad en los ajustes. Busca [BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui), instálalo y actívalo. Si ya lo tienes, busca actualizaciones en esa misma sección.

Para instalarlo manualmente, cierra Obsidian y descarga `main.js`, `manifest.json` y `styles.css` desde **Assets** en la [versión 0.16.2](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.2). Coloca los tres archivos directamente en `.obsidian/plugins/bigbboy-agent-pulse-ui/` dentro de tu bóveda. Si actualizas, conserva `data.json`. Vuelve a abrir la bóveda y activa el complemento. El núcleo de Rust ya viene integrado como WebAssembly.

También puedes descargar y descomprimir el [ZIP con los tres archivos del complemento](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-v0.16.2-R16-Plugin.zip).

**Prueba los sistemas del vídeo.** Descarga la [bóveda de demostración](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip), descomprime el ZIP y abre la carpeta en Obsidian como una bóveda independiente. Contiene 257 notas ficticias en chino, 236 enlaces internos y 14 notas aisladas. Instala y activa el complemento también en esta bóveda. Abre el grafo global y pulsa **Demo**.

## Primer recorrido

1. Abre el grafo y pulsa la esfera flotante. El icono del globo permite elegir el idioma. Pulsa **Ajustar el grafo** para ver el conjunto.
2. Acércate a un grupo. Sin contar la estrella central, de 1 a 12 notas forman una órbita, de 13 a 27 forman varias y a partir de 28 se ven de 6 a 9 brazos en espiral. Las notas sin enlaces dejan una estela de cometa. Los colores de grupo personalizados tienen prioridad.
3. Pulsa **Demo**. Si hay suficientes notas visibles, el ojo recorre grupos de 3 a 5 nodos. La demostración se ejecuta en tu equipo, sin enviar tareas a la IA ni consumir cuota. Pulsa **Detener** para volver a la actividad real.
4. El azul hacia dentro indica lectura y el rojo hacia fuera, escritura. El turquesa señala una revisión y el ámbar, una espera. Con los enlaces atenuados, las conexiones existentes se iluminan de vez en cuando. El polígono fino delimita los objetivos del ojo sin crear enlaces entre las notas.

## Trabajar con IA

El icono de pulso abre el **Monitor de tareas**. Cuando está en espera, el ojo comprueba las notas localmente. Los avatares muestran los eventos que envían los bots. Que el puerto esté a la escucha no indica que haya una tarea en marcha.

- **Codex** necesita una instalación local compatible con la sesión iniciada. Mantén pulsada la tecla Mayús y arrastra una nota al ojo. Comprueba la vista previa y confirma el envío. Si solo necesitas un fragmento, usa **Enviar selección a Codex**. Consulta la respuesta en **Tareas y resultados de Codex**.
- **Grok Bot** requiere Obsidian 1.11.4 o posterior con almacenamiento de secretos. Abre **Conectar Grok Bot**, copia las instrucciones en una rutina de webhook propia del cliente oficial y vincula la URL y el token Bearer a un avatar. El equipo conectado debe permitir las respuestas locales. Un código HTTP 200 solo confirma la entrega. El progreso y el resultado aparecen cuando el bot los comunica.
- **Revisar notas** permite localizar notas aisladas o archivos con el mismo nombre. Comprueba los enlaces sugeridos antes de insertarlos.

### Privacidad

El servicio de eventos escucha de forma predeterminada en `127.0.0.1:18923`. El complemento puede consultar registros locales de sesiones a los que tenga acceso y guardar tareas y respuestas en el equipo. Al confirmar una tarea de IA, envías el contenido de la vista previa al proveedor elegido y puedes consumir cuota. Comparte solo datos que estés autorizado a enviar.

## Licencia

© 2026 orchidboy92jerry · BigBBoy. Todos los derechos reservados. Uso gratuito en Obsidian exclusivamente personal y no comercial. El uso comercial, la redistribución y las obras derivadas requieren autorización previa por escrito. El código es público y se rige por la [licencia](./LICENSE) del autor, sin licencia de código abierto.
