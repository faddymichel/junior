import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { spawnSync as command } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export default class Junior {

// the prompt telling the model how to answer, it lives next to this file
#instructions = readFileSync ( new URL ( './instructions.md', import .meta .url ), 'utf8' );

// how long an answer we accept, tunable through the environment
#maxTokens = Number ( process .env [ 'JUNIOR_MAX_TOKENS' ] ) || 32000;

// which API we talk to, claude unless told otherwise
#provider = process .env [ 'JUNIOR_PROVIDER' ] ?? 'claude';

async main ( ... argv ) {

// "--dry-run" prints the outcome instead of writing and committing it
const dryRun = argv .includes ( '--dry-run' );

// the user names the files, we never look at what the repository changed
const files = [ ... new Set ( argv .filter ( entry => entry !== '--dry-run' ) ) ];

if ( files .length === 0 ) {

console .log ( 'Junior: give me files to work on!' );

return;

}

// every path the user gives is read and written relative to the repository root
const root = this .#root ();

// we only work on files the repository already tracks
for ( const file of files )
if ( ! this .#tracked ( root, file ) )
throw `Junior: "${ file }" is not in the repository, I give up!`;

// collect the current content of each file the user asked for
const sources = {};

for ( const file of files )
try {

sources [ file ] = readFileSync ( this .#resolve ( root, file ), 'utf8' );

} catch ( error ) {

throw `Junior: I cannot read "${ file }"!\n${ error }`;

}

// the payload the model answers to, with a commit template to fill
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

// on a dry run we only show the commit and the files it would touch
if ( dryRun ) {

console .log ( commit );

for ( const file of Object .keys ( edits ) )
console .log ( `* ${ file }` );

return;

}

// write back every file the model returned, staying inside the repository
const written = [];

for ( const [ file, output ] of Object .entries ( edits ) ) {

// the model is not allowed to invent files the repository does not track
if ( ! this .#tracked ( root, file ) )
throw `Junior: "${ file }" is not in the repository, I give up!`;

writeFileSync ( this .#resolve ( root, file ), output );

written .push ( file );

}

// stage exactly what we wrote, then commit it
this .#git ( [ 'add', '--', ... written ] );
this .#git ( [ 'commit', '-m', commit ] );

};

// run a git command and hand back its output, throwing on failure
#git ( argv, options = {} ) {

const { status, stdout, stderr } = command ( 'git', argv, options );

if ( status !== 0 )
throw `Junior: "git ${ argv .join ( ' ' ) }" failed!\n${ ( stderr ?? '' ) .toString () }`;

return stdout .toString ();

};

// find the repository root, giving up when we are not inside a working repository
#root () {

let root;

try {

root = this .#git ( [ 'rev-parse', '--show-toplevel' ] ) .trimEnd ();

} catch {

throw 'Junior: this is not a git repository, I give up!';

}

if ( root === '' )
throw 'Junior: this is not a git repository, I give up!';

return root;

};

// ask git whether it tracks the file, anything outside the repository is a no
#tracked ( root, file ) {

let path;

try {

path = this .#resolve ( root, file );

} catch {

return false;

}

const { status } = command ( 'git', [ 'ls-files', '--error-unmatch', '--', path ], { cwd: root } );

return status === 0;

};

// turn a user path into an absolute one, refusing anything outside the repository
#resolve ( root, file ) {

const path = resolve ( root, file );
const inside = relative ( root, path );

if ( inside === '' || inside .startsWith ( '..' ) || isAbsolute ( inside ) )
throw `Junior: I refuse to touch "${ file }", it is outside the repository!`;

return path;

};

// pull the JSON object out of the answer and make sure it holds what we need
#parse ( response ) {

// models like to wrap their answer in a code fence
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

// each file has to come back as plain text we can write
for ( const [ file, input ] of Object .entries ( files ) )
if ( typeof input !== 'string' )
throw `"files.${ file }" is not a string`;

if ( typeof commit !== 'string' || commit .trim () === '' )
throw '"commit" is not a non-empty string';

return { files, commit };

};

// send the payload to the configured provider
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

// the anthropic client, built once on first use
get #claudeAPI () {

return this .#anthropic ??= new Anthropic ( { apiKey: process .env [ 'ANTHROPIC_API_KEY' ] } );

};

claude ( content ) {

// stream so the thinking shows up on stderr while we wait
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

// the google client, built once on first use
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

// the openAI client, built once on first use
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
