// Fictional course contents (core_course_get_contents shape). No real materials.
import { ts } from './deadlines.js';

const BASE = 'https://moodle.example.test/webservice/pluginfile.php';

export const file = (
  ctx: number,
  path: string,
  name: string,
  modified: string,
  size = 1000,
  mime = 'application/pdf',
) => ({
  type: 'file',
  filename: name,
  filepath: path,
  filesize: size,
  fileurl: `${BASE}/${ctx}/mod_resource/content/1${path}${encodeURIComponent(name)}?forcedownload=1`,
  timemodified: ts(modified),
  mimetype: mime,
});

export const ARQCP_CONTENTS = [
  {
    id: 1,
    name: '',
    section: 0,
    uservisible: true,
    summary: '<p>Bem-vindos</p>',
    modules: [
      {
        id: 10,
        name: 'Avisos',
        modname: 'forum',
        uservisible: true,
        contents: [],
      },
      {
        id: 11,
        name: 'Ficha da unidade curricular',
        modname: 'resource',
        contextid: 500,
        uservisible: true,
        contents: [file(500, '/', 'fuc.pdf', '2026-09-01T09:00:00Z', 2048)],
      },
    ],
  },
  {
    id: 2,
    name: 'Introdução',
    section: 1,
    uservisible: true,
    modules: [
      {
        id: 12,
        name: 'Slides',
        modname: 'folder',
        contextid: 501,
        uservisible: true,
        contents: [
          file(501, '/', 'aula01.pdf', '2026-09-15T09:00:00Z', 1_500_000),
          file(501, '/extra/', 'aula02.pdf', '2026-11-15T09:00:00Z', 2_500_000),
        ],
      },
      {
        id: 13,
        name: 'Manual RISC-V',
        modname: 'url',
        uservisible: true,
        contents: [
          { type: 'url', filename: 'Manual', fileurl: 'https://example.test/riscv', filesize: 0 },
        ],
      },
      {
        id: 14,
        name: 'Escondido',
        modname: 'resource',
        uservisible: false,
        contents: [file(502, '/', 'segredo.pdf', '2026-11-16T09:00:00Z')],
      },
    ],
  },
  {
    id: 3,
    name: 'Secção escondida',
    section: 2,
    uservisible: false,
    modules: [],
  },
];

export const ESINF_CONTENTS = [
  {
    id: 20,
    name: 'Sprint 1',
    section: 1,
    modules: [
      {
        id: 30,
        name: 'Enunciado',
        modname: 'resource',
        contextid: 600,
        contents: [file(600, '/', 'enunciado.pdf', '2026-11-16T12:00:00Z')],
      },
    ],
  },
];
