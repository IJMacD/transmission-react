#!/bin/bash

set -e

CONTEXT=${CONTEXT:-default}
NS=${NS:-default}
POD=${POD:-transmission-0}

cd "$(dirname "$0")"

yarn build

(cd dist && kubectl --context=$CONTEXT -n $NS cp . $POD:/ui -c transmission)