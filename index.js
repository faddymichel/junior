import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { spawnSync as command } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export default class Junior {

#defaults = [ '--ignore-submodules', '--untracked-files=no' ];

#instructions = readFileSync ( new URL ( './instructions.md', import .meta .url ), 'utf8' );

#maxTokens = Number ( process .env [ 'JUNIOR_MAX_TOKENS' ] ) || 32000;

#provider = process .env [ 'JUNIOR_PROVIDER' ] ?? 'claude';

async main ( ... argv ) {

const dryRun = argv .includes ( '--dry-run' );
const pathspec = argv .filter ( entry => entry !== '--dry-run' );

const root = this .#git ( [ 'rev-parse', '--show-toplevel' ] ) .trimEnd ();
const files = this .#status ( pathspec );

if ( files .length === 0 ) {

console .log ( 'Junior: nothing to work on!' );

return;

}

const sources = {};

for ( const file of files )
sources [ file ] = readFileSync ( this .#resolve ( root, file ), 'utf8' );

const input = JSON .stringify ( {

instructions: this .#instructions,
files: sources,
commit: `={ write a title for your commit }=

${ files .map ( file => `* ${ file }: ={ write what you edited in this file }=` ) .join ( '\n' ) }`

} );

let edits, commit;

try {

const response = await this .#ask ( input );

( { files: edits, commit } = this .#parse ( response ) );

} catch ( error ) {

throw `Junior: my mind is not working well!\n${ error }`;

}

if ( dryRun ) {

console .log ( commit );

for ( const file of Object .keys ( edits ) )
console .log ( `* ${ file }` );

return;

}

const written = [];

for ( const [ file, output ] of Object .entries ( edits ) ) {

writeFileSync ( this .#resolve ( root, file ), output );

written .push ( file );

}

this .#git ( [ 'add', '--', ... written ] );
this .#git ( [ 'commit', '-m', commit ] );

};

#git ( argv, options = {} ) {

const { status, stdout, stderr } = command ( 'git', argv, options );

if ( status !== 0 )
throw `Junior: "git ${ argv .join ( ' ' ) }" failed!\n${ ( stderr ?? '' ) .toString () }`;

return stdout .toString ();

};

#status ( pathspec ) {

const raw = this .#git ( [

'-c',
'core.quotePath=false',
'status',
'--short',
'-z',
... this .#defaults,
... pathspec

] );

const entries = raw .split ( '\0' );
const files = [];

for ( let index = 0; index < entries .length; index ++ ) {

const entry = entries [ index ];

if ( entry === '' )
continue;

const state = entry .slice ( 0, 2 );
const file = entry .slice ( 3 );

// a rename or a copy is followed by its original path
if ( state [ 0 ] === 'R' || state [ 0 ] === 'C' )
index ++;

// a deleted file has nothing left to read
if ( state [ 0 ] === 'D' || state [ 1 ] === 'D' )
continue;

if ( file !== '' )
files .push ( file );

}

return files;

};

#resolve ( root, file ) {

const path = resolve ( root, file );
const inside = relative ( root, path );

if ( inside === '' || inside .startsWith ( '..' ) || isAbsolute ( inside ) )
throw `Junior: I refuse to touch "${ file }", it is outside the repository!`;

return path;

};

#parse ( response ) {

let text = ( response ?? '' ) .trim ()
.replace ( /^```(?:json)?\s*/i, '' )
.replace ( /\s*```$/, '' )
.trim ();

const start = text .indexOf ( '{' );
const end = text .lastIndexOf ( '}' );

if ( start === -1 || end === -1 || end < start )
throw 'the response holds no JSON object';

text = text .slice ( start, end + 1 );

const output = JSON .parse ( text );

if ( output === null || typeof output !== 'object' )
throw 'the response is not an object';

const { files, commit } = output;

if ( files === null || typeof files !== 'object' )
throw '"files" is not an object';

for ( const [ file, input ] of Object .entries ( files ) )
if ( typeof input !== 'string' )
throw `"files.${ file }" is not a string`;

if ( typeof commit !== 'string' || commit .trim () === '' )
throw '"commit" is not a non-empty string';

return { files, commit };

};

#ask ( input ) {

switch ( this .#provider ) {

case 'claude':
return this .claude ( input );

case 'gemini':
return this .gemini ( input );

case 'openAI':
return this .openAI ( input );

default:
throw `Junior: I do not know the provider "${ this .#provider }"!`;

}

};

#anthropic;

get #claudeAPI () {

return this .#anthropic ??= new Anthropic ( { apiKey: process .env [ 'ANTHROPIC_API_KEY' ] } );

};

claude ( content ) {

return this .#claudeAPI .messages .stream ( {

max_tokens: this .#maxTokens,
messages: [ {

role: 'user',
content

} ],
model: 'claude-opus-5'

} )
.on ( 'text', text => process .stderr .write ( text ) )
.finalText ();

};

#google;

get #geminiAPI () {

return this .#google ??= new GoogleGenAI ( {} );

};

gemini ( contents ) {

return this .#geminiAPI .models .generateContent ( {

model: 'gemini-flash-latest',
contents

} ) .then ( ( { text } ) => text );

};

#open;

get #openAIAPI () {

return this .#open ??= new OpenAI;

};

openAI ( input ) {

return this .#openAIAPI .responses .create ( {

model: 'gpt-5.2',
instructions: this .#instructions,
input

} ) .then ( ( { output_text } ) => output_text );

};

};
