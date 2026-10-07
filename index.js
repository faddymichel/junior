import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { spawnSync as command } from 'node:child_process';
import { parse } from 'node:path';

export default class Junior {

#defaults = [ '--ignore-submodules', '--untracked-files=no' ];
#files;

#path = parse ( new URL ( import .meta .url ) .pathname ) .dir;
#instructions = command ( 'cat', [ this .#path + '/instructions.md' ] ) .stdout .toString ();

async main ( ... argv ) {

command ( 'git', [ 'add', '--all' ] );

const { status, stdout, stderr } = command ( 'git', [

'status',
'--short',
... this .#defaults,
... argv

] );

if ( status !== 0 )
throw stderr .toString ();

const files = this .#files = stdout .toString ()
.trimEnd ()
.split ( '\n' )
.map ( entry => entry .slice ( 3 ) );

const input = {};

for ( const file of files )
input [ file ] = command ( 'cat', [ file ] ) .stdout .toString ();

try {

const response = await this .claude ( JSON .stringify ( {

insstructions: this .#instructions,
files: input,
commit: `={ write a title for your commit }=

${ this .#files .map ( file => `* ${ file }: ={ write what you edited in this file }=` ) .join ( '\n' ) }`

} ) );

console .log ( response );

const output = JSON .parse ( response );
const { files, commit } = output;

for ( const [ file, input ] of Object .entries ( files ) )
command ( 'bash', [ '-c', `cat - > ${ file }` ], { input } );

command ( 'git', [ 'add', '--all' ] );
command ( 'git', [ 'commit', '-m', commit ] );

} catch ( error ) {

throw `Junior: my mind is not working well!
${ error .toString () }`;

}

};

#claude = new Anthropic ( { apiKey: process .env [ 'ANTHROPIC_API_KEY' ] } );

claude ( content ) {

return new Promise ( resolve => {

const contents = [];

this .#claude .messages .stream ( {

max_tokens: 128000,
messages: [ {

role: 'user',
content

} ],
model: "claude-opus-5"

} ) .on ( 'contentBlock', content => {

console .log ( content .text );

contents .push ( content .text )

} )
.on ( 'message', () => resolve ( contents .join ( '\n' ) ) );

} );

};

#gemini = new GoogleGenAI ( {} );

gemini ( contents ) {

return this .#gemini .models .generateContent ( {

model: 'gemini-flash-latest',
contents

} ) .then ( ( { text } ) => text );

};

#openAI = new OpenAI;

openAI ( input ) {

return this .#openAI .responses .create ( {

model: 'gpt-5.2',
instructions,
input

} ) .then ( ( { output_text } ) => output_text );

};

};
