export const ErrorEntry = ({ code, cause, children }) => {
  const parts = code.split("_");
  return (
    <div className="not-prose border-b border-gray-200 py-4 dark:border-gray-800">
      <a
        href={`/errors/${code.toLowerCase()}`}
        className="font-mono text-sm font-semibold text-primary dark:text-primary-light"
      >
        {parts.map((part, i) => (
          <span key={i}>
            {i > 0 && (
              <>
                _<wbr />
              </>
            )}
            {part}
          </span>
        ))}
      </a>
      <dl
        className="mt-2 text-sm leading-relaxed"
        style={{ display: "grid", gridTemplateColumns: "3.5rem minmax(0, 1fr)", columnGap: "1rem", rowGap: "0.375rem", margin: "0.5rem 0 0" }}
      >
        <dt className="font-medium text-gray-500 dark:text-gray-400" style={{ margin: 0 }}>Cause</dt>
        <dd style={{ margin: 0 }} className="text-gray-700 dark:text-gray-300">{cause}</dd>
        <dt className="font-medium text-gray-500 dark:text-gray-400" style={{ margin: 0 }}>Fix</dt>
        <dd style={{ margin: 0 }} className="text-gray-900 dark:text-gray-100">{children}</dd>
      </dl>
    </div>
  );
};

export const ErrorEntries = ({ children }) => (
  <div className="my-4 border-t border-gray-200 dark:border-gray-800">{children}</div>
);
