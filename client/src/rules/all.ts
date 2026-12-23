// Every rule system's UI the client has.
//  - the built-in D&D 5e UI lives in rules/dnd5e;
//  - every rules module ships its UI as modules/<folder>/ui/index.tsx, found here by its place: a new rule system needs
//    no change in the client, only its folder.
import './dnd5e';
import './generic';

import.meta.glob('../../../modules/*/ui/index.tsx', { eager: true });
