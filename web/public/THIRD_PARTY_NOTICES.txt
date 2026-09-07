# Third-party components

SPSO application source is GPL-3.0. Dependency versions and their license notices are packaged in `public/licenses`.

- Pyodide 0.29.4: MPL-2.0. Unmodified runtime distribution from the `pyodide` npm package. Source: https://github.com/pyodide/pyodide/tree/0.29.4 . Its CPython runtime is Python 3.13.2: https://www.python.org/downloads/release/python-3132/ . The Python license and historical notices are included in `public/licenses/PYTHON.txt`.
- React, Three.js, Base UI, shadcn and vinext: see the exact installed versions and copied notices in `public/licenses`.
- Rust standard library: MIT or Apache-2.0; see https://github.com/rust-lang/rust . The application Rust library source is included in `engine-source/native_core`.

Stormworks game assets and Definitions are not distributed. Users select their own local files. No analysis server or file-upload endpoint is used.
