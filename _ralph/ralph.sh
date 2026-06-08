set -e

if [ -z "$1" ]; then
    echo "Usage: $0 <iterations>"
    exit 1
fi

# jq filter to extract streaming text from assistant messages
stream_text='select(.type == "assistant").message.content[]? | select(.type == "text").text // empty | gsub("\n"; "\r\n") | . + "\r\n\n"'

# jq filter to extract final result
final_result='select(.type == "result").result // empty'

for ((i=1; i<=$1; i++)); do
    echo "Iteration $i"
    echo "--------------------------------"

    prompt_file=$(mktemp)
    trap "rm -f $prompt_file" EXIT

    output_file=$(mktemp)
    trap "rm -f $output_file" EXIT

    {
        echo "List of open issues:"
        gh issue list --state open --json number,title,body,comments

        echo 
        echo "Previous RALPH commits:"
        git log --grep="RALPH" -n 10 --format="%H%n%ad%n%B---" --date=short 2>/dev/null || echo "No RALPH commits found"

        echo 
        cat _ralph/prompt.md
    } > "$prompt_file"
    

    claude \
        --verbose \
        --print \
        --output-format stream-json \
        --dangerously-skip-permissions \
        < "$prompt_file" \
    | grep --line-buffered '^{' \
    | tee "$output_file" \
    | jq --unbuffered -rj "$stream_text"

    result=$(jq -r "$final_result" "$output_file")

    if [[ "$result" == *"<promise>COMPLETE</promise>"* ]]; then
        echo "Ralph complete after $i iterations."
        exit 0
    fi
done
