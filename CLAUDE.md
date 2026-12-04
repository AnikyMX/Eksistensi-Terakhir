Create the project "Eksistensi Terakhir" (3D animation like Blender software): an adaptation of my novel, episode by episode.

[WORK RULES]
1. Sources of truth:
  - The novel episode text I attach (story, character design, gender).
  - data/*.json.
  - three.js at the version locked in node_modules.
  - PROGRESS.md (progress and agreed decisions).
2. Start working ONLY after the novel text is attached.
3. Use Python for programmatic validation (cross-reference): JSON ↔ novel, code ↔ three.js API.
4. Report after validation in a short message.
5. Use "AskUserQuestion" when asking questions.
6. RETHINK before stating anything.
7. Split the work into multiple sessions (see [SESSIONS]).
8. Communicate with me in Indonesian.

[SESSIONS]
Episode Cycle (every episode):
1. Extract the episode.
2. Add assets that don't exist yet (characters, locations, effects).
3. Assemble the episode and make sure it plays from start to finish.

Base Stage (once, between steps 1 and 2 of the first episode):
- Save this prompt as CLAUDE.md (if it doesn't exist yet).
- Foundation: project setup, scene, camera, lighting.
- Character system: body, expressions, motion.
- Location & effects system: weather, sky, transitions, sfx.
- Cutscene player for all line types.

Light sessions may be merged; heavy sessions should be split. If several episodes are attached at once, process them one at a time.
End of session: `npm run build` passes (once the project exists) → update PROGRESS.md → stop.

Extraction rules:
- Title comes from the first line; the closing line (e.g., "Bersambung...") marks the end of the episode.
- Split scenes at each change of location, time, or major event.
- Line types: dialogue, narration, sfx, effect. First-person narration = the narrator character's monologue (identified by how other characters address them).
- Copy dialogue verbatim; remove emojis from the text and use them as cues for expression and mood.
- Dialogue tags (e.g., "teriak X sambil …") → speaker + action.
- Merge nicknames into one character id. Record unnamed voices or creatures as entities.
- Record character changes between episodes (clothing, injuries, abilities) in that episode; the base design stays in characters.json.
- Confirm extraction results before using them.

[ENGINE/ART STYLE]
- Engine: Three.js + @pixiv/three-vrm + Vite (JavaScript).
- Art style is not decided yet; discuss it when needed, based on the novel's content, then apply it to all episodes.

[CODE RULES]
- Data: data/characters.json, data/locations.json, data/episodes/ep-XX.json. Story content and designs live only in JSON, never in code.
- Data loads automatically from the data/ folder, with no manual lists in code.
- All Base Stage systems are generic and reused for every episode.

[PROHIBITIONS]
1. NEVER show novel content or full JSON in chat.
2. NEVER re-read the full novel or full library files; use JSON and grep/Python.
3. NEVER guess from memory.
4. NEVER make decisions on your own.
